import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export class PoseUnavailableError extends Error {
  code = "POSE_ENGINE_UNAVAILABLE";
  constructor(message: string) {
    super(message);
  }
}

export type Landmark = { x: number; y: number; z?: number; visibility?: number };
export type PoseFrame = { t: number; landmarks: Landmark[] };

export type PoseAnalysis = {
  engine: string;
  engineVersion: string | null;
  status: "analyzed" | "unavailable" | "failed";
  framesAnalyzed: number;
  poseDetected: boolean;
  reps: number | null;
  movement: string | null;
  quality: number | null;
  confidence: number | null;
  notes: string;
  landmarks: Array<{ t: number; angle: number | null }>;
};

export interface PoseAnalyzer {
  name: string;
  version: string;
  analyze(frames: Array<{ t: number; buffer: Buffer }>): Promise<PoseFrame[]>;
}

const FRAME_COUNT = Number(process.env.POSE_FRAME_COUNT ?? 8);

export function ffmpegBinary() {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

async function runBinary(binary: string, args: string[]) {
  try {
    return await execFileAsync(binary, args, { maxBuffer: 8 * 1024 * 1024, timeout: 60_000 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      throw new PoseUnavailableError(
        `ffmpeg was not found (looked for "${binary}"). Set FFMPEG_PATH or install ffmpeg to enable frame extraction.`
      );
    }
    throw new Error(`ffmpeg failed: ${String((error as Error).message).slice(0, 300)}`);
  }
}

/** Extracts evenly spaced JPEG frames from a video into a temp directory. */
export async function extractFrames(
  videoPath: string,
  count = FRAME_COUNT
): Promise<{ frames: Array<{ t: number; buffer: Buffer }>; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "c30-frames-"));
  const binary = ffmpegBinary();
  // fps=1/2 samples one frame every two seconds; scale keeps inference cheap.
  await runBinary(binary, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    videoPath,
    "-vf",
    "fps=1/2,scale=640:-2",
    "-frames:v",
    String(Math.max(2, Math.min(24, count))),
    "-q:v",
    "3",
    path.join(dir, "frame_%03d.jpg"),
  ]);
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".jpg"))
    .sort();
  if (files.length === 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new PoseUnavailableError("No frames could be extracted from this video.");
  }
  const frames = files.map((file, index) => ({
    t: index * 2,
    buffer: fs.readFileSync(path.join(dir, file)),
  }));
  return { frames, dir };
}

export function cleanupFrames(dir: string | null) {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

/** MediaPipe Pose Landmarker adapter. Loaded lazily so the app runs without it. */
export class MediaPipePoseAnalyzer implements PoseAnalyzer {
  name = "mediapipe-pose-landmarker";
  version = "tasks-vision";
  constructor(private modelPath: string) {}

  async analyze(frames: Array<{ t: number; buffer: Buffer }>): Promise<PoseFrame[]> {
    if (!fs.existsSync(this.modelPath)) {
      throw new PoseUnavailableError(
        `Pose model not found at ${this.modelPath}. Download pose_landmarker_lite.task and set MEDIAPIPE_POSE_MODEL.`
      );
    }
    let vision: {
      FilesetResolver: { forVisionTasks: (path: string) => Promise<unknown> };
      PoseLandmarker: {
        createFromOptions: (fileset: unknown, options: unknown) => Promise<{
          detect: (image: unknown) => { landmarks?: Landmark[][] };
          close?: () => void;
        }>;
      };
    };
    try {
      // @ts-expect-error optional dependency, installed only when pose analysis is enabled
      vision = await import("@mediapipe/tasks-vision");
    } catch {
      throw new PoseUnavailableError(
        "MediaPipe is not installed. Run `npm i @mediapipe/tasks-vision` and provide MEDIAPIPE_POSE_MODEL to enable pose analysis."
      );
    }
    const fileset = await vision.FilesetResolver.forVisionTasks(
      path.join(process.cwd(), "node_modules/@mediapipe/tasks-vision/wasm")
    );
    const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: this.modelPath, delegate: "CPU" },
      runningMode: "IMAGE",
      numPoses: 1,
    });
    const results: PoseFrame[] = [];
    try {
      for (const frame of frames) {
        // MediaPipe's ImageSource accepts encoded image bytes.
        const detected = landmarker.detect(frame.buffer);
        const landmarks = detected.landmarks?.[0] ?? [];
        if (landmarks.length) results.push({ t: frame.t, landmarks });
      }
    } finally {
      landmarker.close?.();
    }
    return results;
  }
}

/** External pose microservice adapter (any model behind a small HTTP contract). */
export class HttpPoseAnalyzer implements PoseAnalyzer {
  name = "http-pose-service";
  version = "v1";
  constructor(private url: string) {}

  async analyze(frames: Array<{ t: number; buffer: Buffer }>): Promise<PoseFrame[]> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.POSE_SERVICE_TOKEN
          ? { authorization: `Bearer ${process.env.POSE_SERVICE_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({
        frames: frames.map((f) => ({ t: f.t, image_base64: f.buffer.toString("base64"), mime: "image/jpeg" })),
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`Pose service failed (${res.status})`);
    const data: unknown = await res.json();
    if (!isRecord(data) || !Array.isArray(data.frames) || data.frames.length !== frames.length) {
      throw new Error("Pose service returned an invalid frame list");
    }

    const poses: PoseFrame[] = [];
    for (const [index, frame] of data.frames.entries()) {
      if (!isRecord(frame) || !isFiniteNumber(frame.t) || !Array.isArray(frame.landmarks)) {
        throw new Error(`Pose service returned an invalid frame at index ${index}`);
      }
      if (frame.landmarks.length === 0) continue;
      if (frame.landmarks.length !== 33) {
        throw new Error(`Pose service returned ${frame.landmarks.length} landmarks at index ${index}`);
      }
      const landmarks: Landmark[] = [];
      for (const [landmarkIndex, landmark] of frame.landmarks.entries()) {
        if (
          !isRecord(landmark) ||
          !isFiniteNumber(landmark.x) ||
          !isFiniteNumber(landmark.y) ||
          !isFiniteNumber(landmark.z) ||
          !isFiniteNumber(landmark.visibility)
        ) {
          throw new Error(
            `Pose service returned an invalid landmark at frame ${index}, landmark ${landmarkIndex}`
          );
        }
        landmarks.push({
          x: landmark.x,
          y: landmark.y,
          z: landmark.z,
          visibility: landmark.visibility,
        });
      }
      poses.push({ t: frame.t, landmarks });
    }
    return poses;
  }
}

export function getPoseAnalyzer(): PoseAnalyzer | null {
  const engine = (process.env.POSE_ENGINE || "auto").toLowerCase();
  if (engine === "none" || engine === "disabled") return null;
  if (engine === "http" || (!engine.startsWith("mediapipe") && process.env.POSE_SERVICE_URL)) {
    return process.env.POSE_SERVICE_URL ? new HttpPoseAnalyzer(process.env.POSE_SERVICE_URL) : null;
  }
  if (process.env.MEDIAPIPE_POSE_MODEL) {
    return new MediaPipePoseAnalyzer(process.env.MEDIAPIPE_POSE_MODEL);
  }
  return null;
}

export function poseEngineStatus() {
  const engine = (process.env.POSE_ENGINE || "auto").toLowerCase();
  if (engine === "none" || engine === "disabled") {
    return { enabled: false, reason: "POSE_ENGINE=disabled" };
  }
  if (process.env.POSE_SERVICE_URL) {
    return { enabled: true, engine: "http-pose-service" };
  }
  if (process.env.MEDIAPIPE_POSE_MODEL) {
    return { enabled: true, engine: "mediapipe-pose-landmarker" };
  }
  return { enabled: false, reason: "No POSE_SERVICE_URL or MEDIAPIPE_POSE_MODEL configured" };
}

/* --------------------------------- geometry -------------------------------- */

const JOINTS = {
  leftElbow: [11, 13, 15],
  rightElbow: [12, 14, 16],
  leftKnee: [23, 25, 27],
  rightKnee: [24, 26, 28],
  leftShoulderHip: [13, 11, 23],
  rightShoulderHip: [14, 12, 24],
} as const;

function angleAt(a: Landmark, b: Landmark, c: Landmark) {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const magA = Math.hypot(abx, aby);
  const magC = Math.hypot(cbx, cby);
  if (magA === 0 || magC === 0) return null;
  const cos = Math.max(-1, Math.min(1, dot / (magA * magC)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function seriesFor(frames: PoseFrame[], joints: ReadonlyArray<readonly [number, number, number]>) {
  return frames.map((frame) => {
    const values: number[] = [];
    for (const [a, b, c] of joints) {
      const pa = frame.landmarks[a];
      const pb = frame.landmarks[b];
      const pc = frame.landmarks[c];
      if (!pa || !pb || !pc) continue;
      if ((pa.visibility ?? 1) < 0.4 || (pc.visibility ?? 1) < 0.4) continue;
      const angle = angleAt(pa, pb, pc);
      if (angle !== null) values.push(angle);
    }
    return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
  });
}

function countReps(series: Array<number | null>) {
  const values = series.filter((v): v is number => v !== null);
  if (values.length < 4) return { reps: null, amplitude: 0, thresholdLow: 0, thresholdHigh: 0 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const amplitude = max - min;
  const thresholdLow = min + 0.3 * amplitude;
  const thresholdHigh = min + 0.7 * amplitude;
  let reps = 0;
  let down = false;
  for (const value of values) {
    if (value <= thresholdLow) down = true;
    else if (down && value >= thresholdHigh) {
      reps += 1;
      down = false;
    }
  }
  return { reps: amplitude >= 25 ? reps : null, amplitude, thresholdLow, thresholdHigh };
}

export type MovementReading = {
  movement: "squat" | "elbow_flexion" | "unknown";
  reps: number | null;
  amplitude: number;
  quality: number | null;
  angleSeries: Array<{ t: number; angle: number | null }>;
};

/** Reads a movement pattern from pose landmarks and counts repetitions. */
export function readMovement(frames: PoseFrame[]): MovementReading {
  const knee = seriesFor(frames, [JOINTS.leftKnee, JOINTS.rightKnee]);
  const elbow = seriesFor(frames, [JOINTS.leftElbow, JOINTS.rightElbow]);
  const kneeStats = countReps(knee);
  const elbowStats = countReps(elbow);
  const useKnee = kneeStats.amplitude >= elbowStats.amplitude;
  const series = useKnee ? knee : elbow;
  const stats = useKnee ? kneeStats : elbowStats;
  const movement: MovementReading["movement"] =
    stats.amplitude < 25 ? "unknown" : useKnee ? "squat" : "elbow_flexion";
  const coverage = series.filter((v) => v !== null).length / Math.max(1, series.length);
  const quality =
    stats.amplitude < 25 ? null : Math.round(Math.min(100, 45 + stats.amplitude * 0.5 + coverage * 20));
  return {
    movement,
    reps: stats.reps,
    amplitude: Math.round(stats.amplitude),
    quality,
    angleSeries: series.map((angle, index) => ({
      t: frames[index]?.t ?? index,
      angle: angle === null ? null : Math.round(angle),
    })),
  };
}

export function movementToExercises(movement: MovementReading["movement"]) {
  if (movement === "squat") return ["squat"];
  return [];
}
