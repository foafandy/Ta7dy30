import "server-only";
import crypto from "node:crypto";
import { get, nowIso, run, uid } from "../db";
import type { MatchItem } from "../ai/match";
import { inspectUpload, type AuthenticityReport } from "./authenticity";
import { createVerificationJob, transitionJob } from "./jobs";
import { verifyFood, type FoodVerificationOutcome } from "./food";
import { verifyWorkout } from "./workout";
import type { VerificationJob, VerificationStatus } from "./types";

export class VerificationRejectedError extends Error {
  constructor(public code: "DUPLICATE_UPLOAD" | "UNSUPPORTED_TYPE", message: string) {
    super(message);
  }
}

export type RegisteredUpload = {
  uploadId: string;
  checksum: string;
  authenticity: AuthenticityReport;
};

/**
 * Records the upload and runs authenticity checks before any AI call.
 * Exact re-uploads of the same bytes for the same task are blocked, while
 * visually similar images are allowed but flagged for human review.
 */
export async function registerVerifiedUpload(input: {
  mediaId: string;
  userId: string;
  enrollmentId: string;
  taskId: string;
  kind: "meal" | "workout";
  mime: string;
  buffer: Buffer;
  capturedAt?: string | null;
}): Promise<RegisteredUpload> {
  const checksum = crypto.createHash("sha256").update(input.buffer).digest("hex");
  const uploadedAt = nowIso();
  const authenticity = await inspectUpload({
    declaredMime: input.mime,
    buffer: input.buffer,
    kind: input.mime.startsWith("video/") ? "video" : "image",
    userId: input.userId,
    taskId: input.taskId,
    checksum,
    capturedAt: input.capturedAt ?? null,
    uploadedAt,
  });

  if (authenticity.rejects) {
    const blocking = authenticity.findings.find((f) => f.severity === "high");
    throw new VerificationRejectedError("UNSUPPORTED_TYPE", blocking?.detail ?? "Unsupported upload");
  }

  const exactSameTask = authenticity.duplicates.find(
    (d) => d.method === "checksum" && d.scope === "same_task"
  );
  if (exactSameTask) {
    throw new VerificationRejectedError(
      "DUPLICATE_UPLOAD",
      "This exact file was already submitted for this task."
    );
  }

  const uploadId = uid("upl");
  run(
    `INSERT INTO media_uploads
       (id, media_id, user_id, enrollment_id, task_id, submission_id, kind, mime, bytes, checksum,
        perceptual_hash, hash_bits, captured_at, uploaded_at, status, suspicious, findings_json, created_at)
     VALUES (?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?)`,
    uploadId,
    input.mediaId,
    input.userId,
    input.enrollmentId,
    input.taskId,
    input.kind,
    input.mime,
    input.buffer.byteLength,
    checksum,
    authenticity.perceptualHash,
    authenticity.hashBits || null,
    input.capturedAt ?? null,
    uploadedAt,
    authenticity.suspicious ? "flagged" : "received",
    authenticity.suspicious ? 1 : 0,
    JSON.stringify({ findings: authenticity.findings, duplicates: authenticity.duplicates }),
    uploadedAt
  );

  for (const duplicate of authenticity.duplicates) {
    run(
      `INSERT INTO duplicate_detection_records
         (id, media_upload_id, matched_media_id, matched_media_upload, method, distance, threshold,
          scope, is_duplicate, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      uid("dup"),
      uploadId,
      duplicate.mediaId,
      duplicate.mediaUploadId,
      duplicate.method,
      duplicate.distance,
      duplicate.threshold,
      duplicate.scope,
      duplicate.isDuplicate ? 1 : 0,
      uploadedAt
    );
  }

  return { uploadId, checksum, authenticity };
}

export function attachUploadToSubmission(uploadId: string, submissionId: string) {
  run(`UPDATE media_uploads SET submission_id = ?, status = 'linked' WHERE id = ?`, submissionId, uploadId);
}

type TaskRef = {
  task_id: string;
  user_id: string;
  enrollment_id: string;
  day_index: number;
  title_en: string;
};

export type FoodPipelineResult = {
  job: VerificationJob;
  outcome: FoodVerificationOutcome;
};

export async function runFoodPipeline(args: {
  task: TaskRef;
  submissionId: string;
  planned: MatchItem[];
  mediaId: string;
  uploadId: string;
  buffer: Buffer;
  mime: string;
  authenticity: AuthenticityReport;
}): Promise<FoodPipelineResult> {
  const job = createVerificationJob({
    jobType: "food",
    taskId: args.task.task_id,
    submissionId: args.submissionId,
    mediaUploadId: args.uploadId,
    userId: args.task.user_id,
    enrollmentId: args.task.enrollment_id,
    dayIndex: args.task.day_index,
  });
  transitionJob(job.id, "Processing");
  const outcome = await verifyFood({
    job,
    submissionId: args.submissionId,
    taskTitle: args.task.title_en,
    planned: args.planned,
    image: { buffer: args.buffer, mime: args.mime },
    auth: args.authenticity,
  });
  return { job: transitionJob(job.id, outcome.status), outcome };
}

export async function runWorkoutPipeline(args: {
  task: TaskRef;
  submissionId: string;
  expectedExercises: string[];
  expectedSets: number;
  declaredReps: number | null;
  mediaId: string;
  uploadId: string;
  buffer: Buffer;
  mime: string;
  filePath: string;
  authenticity: AuthenticityReport;
}) {
  const job = createVerificationJob({
    jobType: "workout",
    taskId: args.task.task_id,
    submissionId: args.submissionId,
    mediaUploadId: args.uploadId,
    userId: args.task.user_id,
    enrollmentId: args.task.enrollment_id,
    dayIndex: args.task.day_index,
  });
  transitionJob(job.id, "Processing");
  const outcome = await verifyWorkout({
    job,
    submissionId: args.submissionId,
    expectedExercises: args.expectedExercises,
    expectedSets: args.expectedSets,
    declaredReps: args.declaredReps,
    file: {
      buffer: args.buffer,
      mime: args.mime,
      path: args.filePath,
      isVideo: args.mime.startsWith("video/"),
    },
    auth: args.authenticity,
  });
  return { job: transitionJob(job.id, outcome.status), outcome };
}

/** Moves the verification job of a submission to a reviewed outcome. */
export function setVerificationOutcome(
  submissionId: string,
  status: VerificationStatus,
  patch: { error?: string | null } = {}
) {
  const job = get<{ id: string; status: VerificationStatus }>(
    `SELECT id, status FROM ai_verification_jobs WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1`,
    submissionId
  );
  if (!job) return null;
  try {
    return transitionJob(job.id, status, patch);
  } catch {
    return null;
  }
}
