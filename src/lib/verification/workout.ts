import "server-only";
import { exerciseMatch } from "../ai/match";
import { getVisionProvider } from "../ai/provider";
import { getConfig } from "../adherence";
import {
  PoseUnavailableError,
  cleanupFrames,
  extractFrames,
  getPoseAnalyzer,
  movementToExercises,
  readMovement,
} from "./pose";
import { saveWorkoutResult, transitionJob } from "./jobs";
import type { AuthenticityReport } from "./authenticity";
import type { VerificationJob, VerificationStatus } from "./types";

export type WorkoutVerificationOutcome = {
  status: VerificationStatus;
  verified: boolean;
  matchScore: number | null;
  confidence: number | null;
  engine: string;
  reason: string | null;
};

type Args = {
  job: VerificationJob;
  submissionId: string;
  expectedExercises: string[];
  expectedSets: number;
  declaredReps: number | null;
  file: { buffer: Buffer; mime: string; path: string; isVideo: boolean };
  auth: AuthenticityReport;
};

/**
 * Workout verification. Videos go through frame extraction + the pose engine,
 * still photos through the vision model. When neither engine is configured the
 * job is routed to human review with an explicit reason — never auto-verified.
 */
export async function verifyWorkout(args: Args): Promise<WorkoutVerificationOutcome> {
  const config = getConfig();
  const suspicious = args.auth.suspicious;
  const expected = args.expectedExercises.join(", ");

  if (args.file.isVideo) {
    const analyzer = getPoseAnalyzer();
    if (!analyzer) {
      return saveUnavailable(
        args,
        "pose-engine",
        "No pose engine is configured (POSE_ENGINE / POSE_SERVICE_URL / MEDIAPIPE_POSE_MODEL). Video proof needs a human review."
      );
    }
    let dir: string | null = null;
    try {
      const extracted = await extractFrames(args.file.path);
      dir = extracted.dir;
      const poses = await analyzer.analyze(extracted.frames);
      if (poses.length === 0) {
        saveWorkoutResult({
          job_id: args.job.id,
          submission_id: args.submissionId,
          engine: analyzer.name,
          engine_version: analyzer.version,
          status: "completed",
          expected_exercise: expected,
          detected_exercise: null,
          movement_pattern: null,
          match_score: null,
          reps_estimated: null,
          quality_score: null,
          confidence: null,
          frames_analyzed: extracted.frames.length,
          pose_detected: 0,
          verification_status: "Needs Human Review",
          report_json: JSON.stringify({ frames: extracted.frames.length, poses: 0 }),
          notes: "No body landmarks were detected in the sampled frames.",
          raw_response: null,
        });
        transitionJob(args.job.id, "Needs Human Review", {
          engine: analyzer.name,
          error: "no_pose_detected",
        });
        return {
          status: "Needs Human Review",
          verified: false,
          matchScore: null,
          confidence: null,
          engine: analyzer.name,
          reason: "no_pose_detected",
        };
      }
      const movement = readMovement(poses);
      const detectedNames = movementToExercises(movement.movement);
      let matchScore = 0;
      for (const name of detectedNames) {
        matchScore = Math.max(matchScore, exerciseMatch(args.expectedExercises, name));
      }
      if (!detectedNames.length) matchScore = 0;
      const coverage = poses.length / Math.max(1, extracted.frames.length);
      const confidence = Math.round(Math.min(100, 40 + coverage * 55));
      const repOk =
        movement.reps === null ||
        args.declaredReps === null ||
        args.declaredReps <= 0 ||
        movement.reps >= Math.max(1, Math.floor(args.declaredReps * 0.5));
      const strong =
        matchScore >= 55 &&
        confidence >= config.minConfidence &&
        repOk &&
        !suspicious &&
        movement.movement !== "unknown";

      const status: VerificationStatus = strong ? "Verified" : "Needs Human Review";
      saveWorkoutResult({
        job_id: args.job.id,
        submission_id: args.submissionId,
        engine: analyzer.name,
        engine_version: analyzer.version,
        status: "completed",
        expected_exercise: expected,
        detected_exercise: detectedNames[0] ?? null,
        movement_pattern: movement.movement,
        match_score: matchScore,
        reps_estimated: movement.reps,
        quality_score: movement.quality,
        confidence,
        frames_analyzed: extracted.frames.length,
        pose_detected: 1,
        verification_status: status,
        report_json: JSON.stringify({
          framesAnalyzed: extracted.frames.length,
          posesDetected: poses.length,
          amplitude: movement.amplitude,
          declaredSets: args.expectedSets,
          declaredReps: args.declaredReps,
          angleSeries: movement.angleSeries,
        }),
        notes: `Movement ${movement.movement}, amplitude ${movement.amplitude}°, ${movement.reps ?? 0} reps detected.`,
        raw_response: null,
      });
      transitionJob(args.job.id, status, { engine: analyzer.name });
      return {
        status,
        verified: strong,
        matchScore,
        confidence,
        engine: analyzer.name,
        reason: strong ? null : "needs_human_review",
      };
    } catch (error) {
      if (error instanceof PoseUnavailableError) {
        return saveUnavailable(args, "pose-engine", error.message);
      }
      const message = error instanceof Error ? error.message.slice(0, 400) : "pose analysis failed";
      saveWorkoutResult({
        job_id: args.job.id,
        submission_id: args.submissionId,
        engine: analyzer.name,
        engine_version: analyzer.version,
        status: "failed",
        expected_exercise: expected,
        detected_exercise: null,
        movement_pattern: null,
        match_score: null,
        reps_estimated: null,
        quality_score: null,
        confidence: null,
        frames_analyzed: 0,
        pose_detected: 0,
        verification_status: "Needs Human Review",
        report_json: null,
        notes: message,
        raw_response: null,
      });
      transitionJob(args.job.id, "Needs Human Review", { error: message });
      return {
        status: "Needs Human Review",
        verified: false,
        matchScore: null,
        confidence: null,
        engine: analyzer.name,
        reason: "pose_error",
      };
    } finally {
      cleanupFrames(dir);
    }
  }

  const provider = getVisionProvider();
  if (!provider) {
    return saveUnavailable(
      args,
      "vision",
      "No vision provider is configured (OPENAI_API_KEY). This proof needs a human review."
    );
  }
  try {
    const result = await provider.analyzeWorkout({
      imageBase64: args.file.buffer.toString("base64"),
      mime: args.file.mime,
      context: `Planned exercises for today: ${expected}. Identify the exercise being performed.`,
    });
    const matchScore = exerciseMatch(args.expectedExercises, result.exercise);
    const strong =
      matchScore >= 55 && result.confidence >= config.minConfidence && !suspicious;
    const status: VerificationStatus = strong ? "Verified" : "Needs Human Review";
    saveWorkoutResult({
      job_id: args.job.id,
      submission_id: args.submissionId,
      engine: result.provider,
      engine_version: null,
      status: "completed",
      expected_exercise: expected,
      detected_exercise: result.exercise,
      movement_pattern: null,
      match_score: matchScore,
      reps_estimated: null,
      quality_score: result.quality,
      confidence: result.confidence,
      frames_analyzed: 1,
      pose_detected: result.exercise.toLowerCase() === "unknown" ? 0 : 1,
      verification_status: status,
      report_json: JSON.stringify({ type: "single_frame", exercise: result.exercise }),
      notes: result.notes || null,
      raw_response: result.raw,
    });
    transitionJob(args.job.id, status, { engine: result.provider });
    return {
      status,
      verified: strong,
      matchScore,
      confidence: result.confidence,
      engine: result.provider,
      reason: strong ? null : "needs_human_review",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "verification failed";
    saveWorkoutResult({
      job_id: args.job.id,
      submission_id: args.submissionId,
      engine: provider.name,
      engine_version: null,
      status: "failed",
      expected_exercise: expected,
      detected_exercise: null,
      movement_pattern: null,
      match_score: null,
      reps_estimated: null,
      quality_score: null,
      confidence: null,
      frames_analyzed: 0,
      pose_detected: 0,
      verification_status: "Needs Human Review",
      report_json: null,
      notes: message,
      raw_response: null,
    });
    transitionJob(args.job.id, "Needs Human Review", { error: message });
    return {
      status: "Needs Human Review",
      verified: false,
      matchScore: null,
      confidence: null,
      engine: provider.name,
      reason: "provider_error",
    };
  }
}

function saveUnavailable(args: Args, engine: string, reason: string): WorkoutVerificationOutcome {
  saveWorkoutResult({
    job_id: args.job.id,
    submission_id: args.submissionId,
    engine,
    engine_version: null,
    status: "unavailable",
    expected_exercise: args.expectedExercises.join(", "),
    detected_exercise: null,
    movement_pattern: null,
    match_score: null,
    reps_estimated: null,
    quality_score: null,
    confidence: null,
    frames_analyzed: 0,
    pose_detected: 0,
    verification_status: "Needs Human Review",
    report_json: null,
    notes: reason,
    raw_response: null,
  });
  transitionJob(args.job.id, "Needs Human Review", { engine, error: reason.slice(0, 300) });
  return {
    status: "Needs Human Review",
    verified: false,
    matchScore: null,
    confidence: null,
    engine,
    reason: "engine_unavailable",
  };
}
