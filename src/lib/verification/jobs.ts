import "server-only";
import { all, get, nowIso, run, uid } from "../db";
import type {
  FoodAnalysisResult,
  VerificationBundle,
  VerificationJob,
  VerificationJobType,
  VerificationStatus,
  WorkoutAnalysisResult,
} from "./types";

/**
 * Allowed workflow transitions. Terminal states never move again; a rejected
 * job only continues through a brand-new upload (a new job).
 */
const ALLOWED: Record<VerificationStatus, VerificationStatus[]> = {
  Uploaded: ["Processing", "Needs Human Review", "Needs User Confirmation", "Rejected"],
  Processing: [
    "AI Analyzed",
    "Needs User Confirmation",
    "Needs Human Review",
    "Verified",
    "Rejected",
  ],
  "AI Analyzed": ["Needs User Confirmation", "Needs Human Review", "Verified", "Rejected"],
  "Needs User Confirmation": ["Needs Human Review", "Verified", "Rejected"],
  "Needs Human Review": ["Needs User Confirmation", "Verified", "Rejected"],
  Verified: [],
  Rejected: [],
};

export class VerificationTransitionError extends Error {
  code = "INVALID_TRANSITION";
  constructor(from: VerificationStatus, to: VerificationStatus) {
    super(`Invalid verification transition ${from} -> ${to}`);
  }
}

export function canTransition(from: VerificationStatus, to: VerificationStatus) {
  return from === to || ALLOWED[from].includes(to);
}

export function createVerificationJob(input: {
  jobType: VerificationJobType;
  taskId: string;
  submissionId: string;
  mediaUploadId: string | null;
  userId: string;
  enrollmentId: string;
  dayIndex: number;
  engine?: string | null;
  model?: string | null;
}): VerificationJob {
  const now = nowIso();
  const id = uid("vjob");
  run(
    `INSERT INTO ai_verification_jobs
       (id, media_upload_id, submission_id, task_id, user_id, enrollment_id, day_index,
        job_type, status, engine, model, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,'Uploaded',?,?,?,?)`,
    id,
    input.mediaUploadId,
    input.submissionId,
    input.taskId,
    input.userId,
    input.enrollmentId,
    input.dayIndex,
    input.jobType,
    input.engine ?? null,
    input.model ?? null,
    now,
    now
  );
  return getJob(id)!;
}

export function getJob(jobId: string) {
  return get<VerificationJob>(`SELECT * FROM ai_verification_jobs WHERE id = ?`, jobId);
}

export function jobForSubmission(submissionId: string) {
  return get<VerificationJob>(
    `SELECT * FROM ai_verification_jobs WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1`,
    submissionId
  );
}

export function transitionJob(
  jobId: string,
  to: VerificationStatus,
  patch: { error?: string | null; engine?: string | null; model?: string | null } = {}
) {
  const job = getJob(jobId);
  if (!job) throw new Error("VERIFICATION_JOB_NOT_FOUND");
  if (!canTransition(job.status, to)) throw new VerificationTransitionError(job.status, to);
  const now = nowIso();
  run(
    `UPDATE ai_verification_jobs
        SET status = ?, error = COALESCE(?, error), engine = COALESCE(?, engine),
            model = COALESCE(?, model), updated_at = ?,
            started_at = CASE WHEN ? = 'Processing' AND started_at IS NULL THEN ? ELSE started_at END,
            finished_at = CASE WHEN ? IN ('Verified','Rejected') THEN ? ELSE finished_at END,
            attempts = CASE WHEN ? = 'Processing' THEN attempts + 1 ELSE attempts END
      WHERE id = ?`,
    to,
    patch.error ?? null,
    patch.engine ?? null,
    patch.model ?? null,
    now,
    to,
    now,
    to,
    now,
    to,
    jobId
  );
  return getJob(jobId)!;
}

export function recordVerificationReview(input: {
  jobId: string | null;
  submissionId: string;
  reviewerId: string;
  decision: "Approved" | "Rejected" | "Request New Photo";
  previousStatus: string | null;
  newStatus: string | null;
  note: string | null;
}) {
  run(
    `INSERT INTO verification_reviews
       (id, job_id, submission_id, reviewer_id, decision, previous_status, new_status, note, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    uid("vrev"),
    input.jobId,
    input.submissionId,
    input.reviewerId,
    input.decision,
    input.previousStatus,
    input.newStatus,
    input.note,
    nowIso()
  );
}

export function saveFoodResult(input: Omit<FoodAnalysisResult, "id" | "created_at">) {
  const existing = get<{ id: string }>(
    `SELECT id FROM food_analysis_results WHERE job_id = ?`,
    input.job_id
  );
  const id = existing?.id ?? uid("foodres");
  run(
    `INSERT INTO food_analysis_results
       (id, job_id, submission_id, provider, model, status, detected_foods_json,
        estimated_quantities_json, estimated_calories, estimated_protein, estimated_carbs,
        estimated_fats, plan_match_score, confidence_level, missing_items_json,
        additional_items_json, user_confirmation_required, verification_status, unreadable,
        notes, raw_response, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(job_id) DO UPDATE SET
       provider = excluded.provider, model = excluded.model, status = excluded.status,
       detected_foods_json = excluded.detected_foods_json,
       estimated_quantities_json = excluded.estimated_quantities_json,
       estimated_calories = excluded.estimated_calories,
       estimated_protein = excluded.estimated_protein,
       estimated_carbs = excluded.estimated_carbs, estimated_fats = excluded.estimated_fats,
       plan_match_score = excluded.plan_match_score, confidence_level = excluded.confidence_level,
       missing_items_json = excluded.missing_items_json,
       additional_items_json = excluded.additional_items_json,
       user_confirmation_required = excluded.user_confirmation_required,
       verification_status = excluded.verification_status, unreadable = excluded.unreadable,
       notes = excluded.notes, raw_response = excluded.raw_response`,
    id,
    input.job_id,
    input.submission_id,
    input.provider,
    input.model,
    input.status,
    input.detected_foods_json,
    input.estimated_quantities_json,
    input.estimated_calories,
    input.estimated_protein,
    input.estimated_carbs,
    input.estimated_fats,
    input.plan_match_score,
    input.confidence_level,
    input.missing_items_json,
    input.additional_items_json,
    input.user_confirmation_required,
    input.verification_status,
    input.unreadable,
    input.notes,
    input.raw_response,
    nowIso()
  );
  return get<FoodAnalysisResult>(`SELECT * FROM food_analysis_results WHERE job_id = ?`, input.job_id)!;
}

export function saveWorkoutResult(input: Omit<WorkoutAnalysisResult, "id" | "created_at">) {
  const existing = get<{ id: string }>(
    `SELECT id FROM workout_analysis_results WHERE job_id = ?`,
    input.job_id
  );
  const id = existing?.id ?? uid("workres");
  run(
    `INSERT INTO workout_analysis_results
       (id, job_id, submission_id, engine, engine_version, status, expected_exercise,
        detected_exercise, movement_pattern, match_score, reps_estimated, quality_score,
        confidence, frames_analyzed, pose_detected, verification_status, report_json,
        notes, raw_response, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(job_id) DO UPDATE SET
       engine = excluded.engine, engine_version = excluded.engine_version,
       status = excluded.status, expected_exercise = excluded.expected_exercise,
       detected_exercise = excluded.detected_exercise,
       movement_pattern = excluded.movement_pattern, match_score = excluded.match_score,
       reps_estimated = excluded.reps_estimated, quality_score = excluded.quality_score,
       confidence = excluded.confidence, frames_analyzed = excluded.frames_analyzed,
       pose_detected = excluded.pose_detected, verification_status = excluded.verification_status,
       report_json = excluded.report_json, notes = excluded.notes,
       raw_response = excluded.raw_response`,
    id,
    input.job_id,
    input.submission_id,
    input.engine,
    input.engine_version,
    input.status,
    input.expected_exercise,
    input.detected_exercise,
    input.movement_pattern,
    input.match_score,
    input.reps_estimated,
    input.quality_score,
    input.confidence,
    input.frames_analyzed,
    input.pose_detected,
    input.verification_status,
    input.report_json,
    input.notes,
    input.raw_response,
    nowIso()
  );
  return get<WorkoutAnalysisResult>(
    `SELECT * FROM workout_analysis_results WHERE job_id = ?`,
    input.job_id
  )!;
}

export function verificationBundleForSubmission(submissionId: string): VerificationBundle {
  const job = jobForSubmission(submissionId);
  const upload = job?.media_upload_id
    ? get<VerificationBundle["upload"] & {}>(`SELECT * FROM media_uploads WHERE id = ?`, job.media_upload_id) ??
      null
    : get<VerificationBundle["upload"] & {}>(
        `SELECT * FROM media_uploads WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1`,
        submissionId
      ) ?? null;
  const food = job
    ? get<FoodAnalysisResult>(`SELECT * FROM food_analysis_results WHERE job_id = ?`, job.id) ?? null
    : null;
  const workout = job
    ? get<WorkoutAnalysisResult>(`SELECT * FROM workout_analysis_results WHERE job_id = ?`, job.id) ?? null
    : null;
  const duplicates = upload
    ? all<VerificationBundle["duplicates"][number]>(
        `SELECT * FROM duplicate_detection_records WHERE media_upload_id = ? ORDER BY created_at`,
        upload.id
      )
    : [];
  const reviews = all<VerificationBundle["reviews"][number]>(
    `SELECT r.id, r.decision, r.previous_status, r.new_status, r.note, r.created_at,
            u.email AS reviewer_email
       FROM verification_reviews r LEFT JOIN users u ON u.id = r.reviewer_id
      WHERE r.submission_id = ? ORDER BY r.created_at`,
    submissionId
  );
  return { job: job ?? null, upload: upload ?? null, food, workout, duplicates, reviews };
}
