import "server-only";
import fs from "node:fs";
import { all, audit, get, nowIso, parseJson, run, uid } from "./db";
import { filePathFor, getMedia, saveUpload, signedUrl } from "./storage";
import { compareMeal, exerciseMatch, roundMacros, type MatchItem } from "./ai/match";
import { getVisionProvider } from "./ai/provider";
import { getConfig, refreshDayRecord } from "./adherence";
import { notify } from "./notifications";
import { todayIso } from "./plans";
import {
  VerificationRejectedError,
  attachUploadToSubmission,
  registerVerifiedUpload,
  runFoodPipeline,
  runWorkoutPipeline,
  setVerificationOutcome,
} from "./verification/engine";
import { jobForSubmission, recordVerificationReview } from "./verification/jobs";
import { UploadRateLimitError, assertUploadAllowed } from "./verification/rate-limit";
import type { AuthFinding, AuthenticityReport } from "./verification/authenticity";
import type { FoodAnalysisResult, WorkoutAnalysisResult } from "./verification/types";

export class SubmissionError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export type TaskContext = {
  task_id: string;
  enrollment_id: string;
  user_id: string;
  day_index: number;
  task_date: string;
  kind: "workout" | "meal" | "habit";
  habit_key: string | null;
  ref_id: string | null;
  title_en: string;
  title_ar: string;
  status: string;
  enrollment_status: string;
  started_at: string | null;
  duration_days: number;
};

export function taskContext(userId: string, taskId: string) {
  return get<TaskContext>(
    `SELECT t.id AS task_id, t.enrollment_id, e.user_id, t.day_index, t.task_date, t.kind,
            t.habit_key, t.ref_id, t.title_en, t.title_ar, t.status,
            e.status AS enrollment_status, e.started_at, e.duration_days
       FROM daily_tasks t
       JOIN challenge_enrollments e ON e.id = t.enrollment_id
      WHERE t.id = ? AND e.user_id = ?`,
    taskId,
    userId
  );
}

export function requireOpenTask(userId: string, taskId: string) {
  const task = taskContext(userId, taskId);
  if (!task) throw new SubmissionError("NOT_FOUND");
  if (task.enrollment_status !== "active") throw new SubmissionError("CHALLENGE_INACTIVE");
  if (task.task_date !== todayIso()) throw new SubmissionError("DAY_CLOSED");
  if (task.status === "Approved") throw new SubmissionError("ALREADY_APPROVED");
  if (task.status === "Under Review") throw new SubmissionError("UNDER_REVIEW");
  return task;
}

export function submissionMedia(submissionId: string) {
  return all<{ id: string; mime: string; kind: string; original_name: string | null }>(
    `SELECT m.id, m.mime, m.kind, m.original_name
       FROM submission_media sm JOIN media_files m ON m.id = sm.media_id
      WHERE sm.submission_id = ? ORDER BY m.created_at`,
    submissionId
  );
}

export function latestSubmission(taskId: string) {
  return get<{
    id: string;
    attempt: number;
    status: string;
    note: string | null;
    declared: string | null;
    submitted_at: string;
    reviewed_at: string | null;
    review_note: string | null;
  }>(
    `SELECT id, attempt, status, note, declared, submitted_at, reviewed_at, review_note
       FROM task_submissions WHERE task_id = ? ORDER BY attempt DESC LIMIT 1`,
    taskId
  );
}

export function createSubmission(
  task: TaskContext,
  note: string | null,
  declared: unknown
) {
  const prev = get<{ n: number }>(
    `SELECT COALESCE(MAX(attempt), 0) AS n FROM task_submissions WHERE task_id = ?`,
    task.task_id
  );
  const id = uid("sub");
  run(
    `INSERT INTO task_submissions (id, task_id, user_id, attempt, status, note, declared, submitted_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    id,
    task.task_id,
    task.user_id,
    (prev?.n ?? 0) + 1,
    "Submitted",
    note,
    declared === undefined || declared === null ? null : JSON.stringify(declared),
    nowIso()
  );
  run(
    `UPDATE daily_tasks SET status = 'Submitted', reviewed_at = NULL, reviewed_by = NULL, updated_at = ?
      WHERE id = ?`,
    nowIso(),
    task.task_id
  );
  return id;
}

export function attachMedia(submissionId: string, mediaId: string) {
  run(
    `INSERT OR IGNORE INTO submission_media (submission_id, media_id, role) VALUES (?,?,'proof')`,
    submissionId,
    mediaId
  );
}

/* -------------------------------------------------------------------------- */
/* Meal analysis                                                              */
/* -------------------------------------------------------------------------- */

export function mealById(mealId: string) {
  return get<{
    id: string;
    slot: string;
    name_en: string;
    name_ar: string;
    nutrition_day_id: string;
  }>(`SELECT id, slot, name_en, name_ar, nutrition_day_id FROM meals WHERE id = ?`, mealId);
}

export function mealItems(mealId: string) {
  return all<{
    id: string;
    name_en: string;
    name_ar: string;
    grams: number;
    unit: string;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }>(
    `SELECT id, name_en, name_ar, grams, unit, calories, protein_g, carbs_g, fat_g
       FROM meal_items WHERE meal_id = ? ORDER BY sort_order, id`,
    mealId
  );
}

export function plannedMatchItems(mealId: string): MatchItem[] {
  return mealItems(mealId).map((i) => ({
    name_en: i.name_en,
    name_ar: i.name_ar,
    grams: i.grams,
    calories: i.calories,
    protein: i.protein_g,
    carbs: i.carbs_g,
    fat: i.fat_g,
  }));
}

function firstImage(submissionId: string) {
  return get<{ id: string; mime: string; storage_key: string }>(
    `SELECT m.id, m.mime, m.storage_key
       FROM submission_media sm JOIN media_files m ON m.id = sm.media_id
      WHERE sm.submission_id = ? AND m.mime LIKE 'image/%'
      ORDER BY m.created_at LIMIT 1`,
    submissionId
  );
}

function firstMedia(submissionId: string) {
  return get<{ id: string; mime: string; storage_key: string }>(
    `SELECT m.id, m.mime, m.storage_key
       FROM submission_media sm JOIN media_files m ON m.id = sm.media_id
      WHERE sm.submission_id = ? ORDER BY m.created_at LIMIT 1`,
    submissionId
  );
}

function storedAuthenticity(uploadId: string): AuthenticityReport {
  const row = get<{
    suspicious: number;
    findings_json: string | null;
    perceptual_hash: string | null;
    hash_bits: number | null;
  }>(
    `SELECT suspicious, findings_json, perceptual_hash, hash_bits FROM media_uploads WHERE id = ?`,
    uploadId
  );
  const parsed = parseJson<{ findings?: AuthFinding[] }>(row?.findings_json ?? null, {});
  return {
    perceptualHash: row?.perceptual_hash ?? null,
    hashBits: row?.hash_bits ?? 0,
    findings: parsed.findings ?? [],
    duplicates: [],
    suspicious: Boolean(row?.suspicious),
    rejects: false,
  };
}

function uploadFailure(error: unknown) {
  if (error instanceof VerificationRejectedError) return new SubmissionError(error.code);
  if (error instanceof UploadRateLimitError) return new SubmissionError("RATE_LIMITED");
  return error;
}

function upsertFoodAnalysis(row: {
  submissionId: string;
  provider: string;
  status: "pending" | "completed" | "failed" | "unavailable";
  confidence?: number | null;
  compliance?: number | null;
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  planned?: unknown;
  actual?: unknown;
  detected?: unknown;
  message?: string | null;
  raw?: string | null;
}) {
  const now = nowIso();
  run(
    `INSERT INTO food_analysis
       (id, submission_id, provider, status, confidence, compliance_pct, calories, protein_g,
        carbs_g, fat_g, planned_json, actual_json, detected_json, message, raw_response,
        created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(submission_id) DO UPDATE SET
       provider = excluded.provider, status = excluded.status,
       confidence = excluded.confidence, compliance_pct = excluded.compliance_pct,
       calories = excluded.calories, protein_g = excluded.protein_g,
       carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
       planned_json = excluded.planned_json, actual_json = excluded.actual_json,
       detected_json = excluded.detected_json, message = excluded.message,
       raw_response = excluded.raw_response, updated_at = excluded.updated_at`,
    uid("fa"),
    row.submissionId,
    row.provider,
    row.status,
    row.confidence ?? null,
    row.compliance ?? null,
    row.calories ?? null,
    row.protein ?? null,
    row.carbs ?? null,
    row.fat ?? null,
    row.planned ? JSON.stringify(row.planned) : null,
    row.actual ? JSON.stringify(row.actual) : null,
    row.detected ? JSON.stringify(row.detected) : null,
    row.message ?? null,
    row.raw ?? null,
    now,
    now
  );
}

/**
 * Runs the configured vision provider on the uploaded meal photo and stores the
 * estimate. The task stays in "Submitted" until the user confirms the items.
 */
export async function analyzeFoodSubmission(submissionId: string) {
  const submission = get<{ id: string; task_id: string; user_id: string }>(
    `SELECT id, task_id, user_id FROM task_submissions WHERE id = ?`,
    submissionId
  );
  if (!submission) throw new SubmissionError("NOT_FOUND");
  const task = taskContext(submission.user_id, submission.task_id);
  if (!task || !task.ref_id) throw new SubmissionError("NO_PLANNED_MEAL");
  const planned = plannedMatchItems(task.ref_id);
  const media = firstImage(submissionId);
  if (!media) throw new SubmissionError("MEDIA_REQUIRED");
  const upload = get<{ id: string }>(
    `SELECT id FROM media_uploads WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1`,
    submissionId
  );
  if (!upload) throw new SubmissionError("MEDIA_REQUIRED");

  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(filePathFor(media.storage_key));
  } catch {
    throw new SubmissionError("MEDIA_MISSING");
  }

  const { job, outcome } = await runFoodPipeline({
    task: {
      task_id: task.task_id,
      user_id: task.user_id,
      enrollment_id: task.enrollment_id,
      day_index: task.day_index,
      title_en: task.title_en,
    },
    submissionId,
    planned,
    mediaId: media.id,
    uploadId: upload.id,
    buffer,
    mime: media.mime,
    authenticity: storedAuthenticity(upload.id),
  });

  const result = get<FoodAnalysisResult>(
    `SELECT * FROM food_analysis_results WHERE job_id = ?`,
    job.id
  );
  const detected = parseJson<MatchItem[]>(result?.detected_foods_json ?? null, []);
  const comparison = compareMeal(planned, detected);
  upsertFoodAnalysis({
    submissionId,
    provider: result?.provider ?? outcome.provider,
    status:
      result?.status === "completed"
        ? "completed"
        : result?.status === "unavailable"
          ? "unavailable"
          : "failed",
    confidence: result?.confidence_level ?? null,
    compliance: result?.plan_match_score ?? null,
    calories: result?.estimated_calories ?? null,
    protein: result?.estimated_protein ?? null,
    carbs: result?.estimated_carbs ?? null,
    fat: result?.estimated_fats ?? null,
    planned,
    actual: detected,
    detected: {
      items: detected,
      comparisons: comparison.comparisons,
      missing: parseJson<string[]>(result?.missing_items_json ?? null, []),
      additional: parseJson<string[]>(result?.additional_items_json ?? null, []),
      notes: result?.notes ?? null,
      verificationStatus: outcome.status,
      confidence: result?.confidence_level ?? null,
    },
    message: result?.notes ?? null,
    raw: result?.raw_response ?? null,
  });

  return { status: outcome.status, confidence: outcome.confidence, compliance: outcome.matchScore };
}

export function foodAnalysis(submissionId: string) {
  return get<{
    id: string;
    provider: string;
    status: "pending" | "completed" | "failed" | "unavailable";
    confidence: number | null;
    compliance_pct: number | null;
    calories: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
    planned_json: string | null;
    actual_json: string | null;
    detected_json: string | null;
    message: string | null;
    updated_at: string;
  }>(`SELECT * FROM food_analysis WHERE submission_id = ?`, submissionId);
}

export type DeclaredItem = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export function sanitizeItems(raw: unknown): DeclaredItem[] {
  if (!Array.isArray(raw)) return [];
  const items: DeclaredItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const name = typeof e.name === "string" ? e.name.trim().slice(0, 80) : "";
    if (!name) continue;
    const n = (v: unknown) => {
      const x = typeof v === "string" ? Number(v) : v;
      return typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0;
    };
    items.push({
      name,
      grams: Math.max(1, n(e.grams) || 100),
      calories: n(e.calories),
      protein: n(e.protein),
      carbs: n(e.carbs),
      fat: n(e.fat),
    });
    if (items.length >= 15) break;
  }
  return items;
}

/**
 * Applies the user-confirmed actual items. The verdict is recomputed from those
 * stored values; the AI estimate alone never decides approval.
 */
export function confirmMealActual(
  userId: string,
  submissionId: string,
  items: DeclaredItem[],
  note: string | null
) {
  const sub = get<{ id: string; task_id: string; user_id: string }>(
    `SELECT id, task_id, user_id FROM task_submissions WHERE id = ?`,
    submissionId
  );
  if (!sub || sub.user_id !== userId) throw new SubmissionError("NOT_FOUND");
  const task = requireOpenTask(userId, sub.task_id);
  if (task.kind !== "meal" || !task.ref_id) throw new SubmissionError("WRONG_TASK");
  if (items.length === 0) throw new SubmissionError("ITEMS_REQUIRED");

  const planned = plannedMatchItems(task.ref_id);
  const comparison = compareMeal(planned, items);
  const analysis = foodAnalysis(submissionId);
  const config = getConfig();
  const confidence = analysis?.confidence ?? null;
  const providerAvailable = analysis?.status === "completed";

  const autoApprove =
    providerAvailable &&
    comparison.compliance >= config.autoApproveNutrition &&
    (confidence ?? 0) >= config.minConfidence;

  const taskStatus = autoApprove ? "Approved" : "Under Review";
  const submissionStatus = autoApprove ? "Approved" : "Under Review";
  const now = nowIso();

  run(
    `UPDATE task_submissions SET declared = ?, status = ?, note = COALESCE(?, note),
       reviewed_at = ?, reviewed_by = NULL,
       review_note = ? WHERE id = ?`,
    JSON.stringify({ items, comparison }),
    submissionStatus,
    note,
    autoApprove ? now : null,
    autoApprove ? `Auto-approved: ${comparison.compliance}% match` : null,
    submissionId
  );
  run(
    `UPDATE daily_tasks SET status = ?, updated_at = ?, reviewed_at = ? WHERE id = ?`,
    taskStatus,
    now,
    autoApprove ? now : null,
    task.task_id
  );
  run(
    `UPDATE food_analysis SET compliance_pct = ?, calories = ?, protein_g = ?, carbs_g = ?,
       fat_g = ?, actual_json = ?, status = ?, message = ?, updated_at = ? WHERE submission_id = ?`,
    comparison.compliance,
    comparison.actualTotals.calories,
    comparison.actualTotals.protein,
    comparison.actualTotals.carbs,
    comparison.actualTotals.fat,
    JSON.stringify(items),
    analysis?.status === "unavailable" ? "unavailable" : analysis?.status ?? "completed",
    analysis?.message ?? null,
    now,
    submissionId
  );
  setVerificationOutcome(submissionId, autoApprove ? "Verified" : "Needs Human Review");
  refreshDayRecord(task.enrollment_id, task.day_index);
  audit({
    actorId: userId,
    actorRole: "client",
    action: autoApprove ? "task.auto_approved" : "task.submitted_for_review",
    entity: "daily_tasks",
    entityId: task.task_id,
    meta: { compliance: comparison.compliance, confidence },
  });
  notify(userId, {
    type: autoApprove ? "meal_approved" : "meal_review",
    en: autoApprove
      ? { title: "Meal approved", body: `Your meal matched ${comparison.compliance}% of the plan.` }
      : { title: "Meal submitted for review", body: "A coach will verify your meal." },
    ar: autoApprove
      ? { title: "تم اعتماد الوجبة", body: `مطابقة الوجبة للخطة ${comparison.compliance}%.` }
      : { title: "أُرسلت الوجبة للمراجعة", body: "سيتم التحقق من وجبتك من قبل المشرف." },
    link: "/plan",
    dedupeKey: `meal-decision:${submissionId}:${taskStatus}`,
  });
  return { compliance: comparison.compliance, status: taskStatus, autoApprove };
}

/* -------------------------------------------------------------------------- */
/* Workout verification                                                       */
/* -------------------------------------------------------------------------- */

export function workoutExercises(workoutDayId: string, selectedEquipment?: string | null) {
  const exercises = all<{
    id: string;
    name_en: string;
    name_ar: string;
    sets: number;
    reps: string;
    rest_seconds: number;
    video_url: string | null;
    instructions_en: string | null;
    instructions_ar: string | null;
    equipment: string;
  }>(
    `SELECT id, name_en, name_ar, sets, reps, rest_seconds, video_url, instructions_en, instructions_ar, equipment
       FROM exercises WHERE workout_day_id = ? ORDER BY sort_order, id`,
    workoutDayId
  );
  if (!selectedEquipment) return exercises;
  const selected = selectedEquipment.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (selected.includes("full_gym")) return exercises;
  const known = new Set(["bodyweight", "dumbbells", "barbell", "bands", "machines", "cardio"]);
  const allowed = selected.filter((item) => known.has(item));
  if (!allowed.length) return exercises;
  const filtered = exercises.filter((exercise) => allowed.includes(exercise.equipment)).slice(0, 6);
  const fallbackEquipment = allowed[0];
  const fallbackNames: Record<string, string[]> = {
    bodyweight: ["Bodyweight Squat", "Push-up", "Reverse Lunge", "Glute Bridge", "Plank", "Pike Push-up", "Mountain Climber", "Single-leg Glute Bridge"],
    dumbbells: ["Dumbbell Goblet Squat", "Dumbbell Romanian Deadlift", "Dumbbell Shoulder Press", "Dumbbell Row", "Dumbbell Reverse Lunge", "Dumbbell Floor Press", "Dumbbell Lateral Raise", "Dumbbell Biceps Curl"],
    barbell: ["Barbell Squat", "Barbell Bench Press", "Barbell Row", "Barbell Romanian Deadlift"],
    bands: ["Resistance Band Squat", "Resistance Band Row", "Resistance Band Press", "Resistance Band Pull-apart"],
    machines: ["Leg Press Machine", "Chest Press Machine", "Lat Pulldown Machine", "Seated Row Machine"],
    cardio: ["Treadmill Walk", "Stationary Bike", "Elliptical Trainer"],
  };
  const library = fallbackNames[fallbackEquipment] ?? fallbackNames.bodyweight;
  const existingNames = new Set(filtered.map((exercise) => exercise.name_en.toLowerCase()));
  const additions = library.filter((name) => !existingNames.has(name.toLowerCase())).slice(0, Math.max(0, 6 - filtered.length));
  return [...filtered, ...additions.map((name, index) => ({
    id: `library-${fallbackEquipment}-${index}`,
    name_en: name,
    name_ar: name,
    sets: 3,
    reps: "10-12",
    rest_seconds: 60,
    video_url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise form`)}`,
    instructions_en: "Controlled tempo, full range of motion.",
    instructions_ar: "بإيقاع متحكم ومدى حركة كامل.",
    equipment: fallbackEquipment,
  }))].slice(0, 6);
}

function upsertWorkoutAnalysis(row: {
  submissionId: string;
  provider: string;
  status: "pending" | "completed" | "failed" | "unavailable";
  expected?: string | null;
  detected?: string | null;
  match?: number | null;
  reps?: number | null;
  quality?: number | null;
  confidence?: number | null;
  verdict?: "Verified" | "Needs Review" | "Rejected" | null;
  message?: string | null;
  raw?: string | null;
}) {
  const now = nowIso();
  run(
    `INSERT INTO workout_analysis
       (id, submission_id, provider, status, expected_exercise, detected_exercise, match_score,
        pose_reps, quality_score, confidence, verdict, message, raw_response, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(submission_id) DO UPDATE SET
       provider = excluded.provider, status = excluded.status,
       expected_exercise = excluded.expected_exercise, detected_exercise = excluded.detected_exercise,
       match_score = excluded.match_score, pose_reps = excluded.pose_reps,
       quality_score = excluded.quality_score,
       confidence = excluded.confidence, verdict = excluded.verdict,
       message = excluded.message, raw_response = excluded.raw_response,
       updated_at = excluded.updated_at`,
    uid("wa"),
    row.submissionId,
    row.provider,
    row.status,
    row.expected ?? null,
    row.detected ?? null,
    row.match ?? null,
    row.reps ?? null,
    row.quality ?? null,
    row.confidence ?? null,
    row.verdict ?? null,
    row.message ?? null,
    row.raw ?? null,
    now,
    now
  );
}

/**
 * Verifies workout videos with the configured pose engine and routes unavailable
 * or uncertain analysis to human review; still images use the vision provider.
 */
export async function analyzeWorkoutSubmission(submissionId: string) {
  const sub = get<{ id: string; task_id: string; user_id: string; declared: string | null }>(
    `SELECT id, task_id, user_id, declared FROM task_submissions WHERE id = ?`,
    submissionId
  );
  if (!sub) throw new SubmissionError("NOT_FOUND");
  const task = taskContext(sub.user_id, sub.task_id);
  if (!task || !task.ref_id) throw new SubmissionError("NO_PLANNED_WORKOUT");
  const exercises = workoutExercises(task.ref_id);
  const expectedNames = exercises.map((e) => e.name_en);
  const media = firstMedia(submissionId);
  if (!media) throw new SubmissionError("MEDIA_REQUIRED");
  const upload = get<{ id: string }>(
    `SELECT id FROM media_uploads WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1`,
    submissionId
  );
  if (!upload) throw new SubmissionError("MEDIA_REQUIRED");

  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(filePathFor(media.storage_key));
  } catch {
    throw new SubmissionError("MEDIA_MISSING");
  }
  const declared = parseJson<{ sets?: number; reps?: number }>(sub.declared, {});

  const { job, outcome } = await runWorkoutPipeline({
    task: {
      task_id: task.task_id,
      user_id: task.user_id,
      enrollment_id: task.enrollment_id,
      day_index: task.day_index,
      title_en: task.title_en,
    },
    submissionId,
    expectedExercises: expectedNames,
    expectedSets: declared.sets ?? 0,
    declaredReps: declared.reps ?? null,
    mediaId: media.id,
    uploadId: upload.id,
    buffer,
    mime: media.mime,
    filePath: filePathFor(media.storage_key),
    authenticity: storedAuthenticity(upload.id),
  });

  const result = get<WorkoutAnalysisResult>(
    `SELECT * FROM workout_analysis_results WHERE job_id = ?`,
    job.id
  );
  upsertWorkoutAnalysis({
    submissionId,
    provider: result?.engine ?? outcome.engine,
    status:
      result?.status === "completed"
        ? "completed"
        : result?.status === "unavailable"
          ? "unavailable"
          : "failed",
    expected: result?.expected_exercise ?? expectedNames.join(", "),
    detected: result?.detected_exercise ?? null,
    match: result?.match_score ?? null,
    reps: result?.reps_estimated ?? null,
    quality: result?.quality_score ?? null,
    confidence: result?.confidence ?? null,
    verdict:
      outcome.status === "Verified"
        ? "Verified"
        : outcome.status === "Rejected"
          ? "Rejected"
          : "Needs Review",
    message: result?.notes ?? null,
    raw: result?.raw_response ?? null,
  });

  return { status: outcome.status, verified: outcome.verified, match: outcome.matchScore };
}

export function workoutAnalysis(submissionId: string) {
  return get<{
    id: string;
    provider: string;
    status: string;
    expected_exercise: string | null;
    detected_exercise: string | null;
    match_score: number | null;
    pose_reps: number | null;
    quality_score: number | null;
    confidence: number | null;
    verdict: string | null;
    message: string | null;
    updated_at: string;
  }>(`SELECT * FROM workout_analysis WHERE submission_id = ?`, submissionId);
}

/* -------------------------------------------------------------------------- */
/* Habits                                                                     */
/* -------------------------------------------------------------------------- */

export function logHabit(
  userId: string,
  taskId: string,
  note: string | null,
  declared: unknown
) {
  const task = requireOpenTask(userId, taskId);
  if (task.kind !== "habit") throw new SubmissionError("WRONG_TASK");
  const now = nowIso();
  const submissionId = createSubmission(task, note, declared);
  run(
    `UPDATE task_submissions SET status = 'Approved', reviewed_at = ?, review_note = 'habit log'
      WHERE id = ?`,
    now,
    submissionId
  );
  run(
    `UPDATE daily_tasks SET status = 'Approved', updated_at = ?, reviewed_at = ? WHERE id = ?`,
    now,
    now,
    task.task_id
  );
  refreshDayRecord(task.enrollment_id, task.day_index);
  return submissionId;
}

/* -------------------------------------------------------------------------- */
/* Upload entry points                                                        */
/* -------------------------------------------------------------------------- */

export async function uploadMealProof(
  userId: string,
  taskId: string,
  file: File,
  note: string | null
) {
  const task = requireOpenTask(userId, taskId);
  if (task.kind !== "meal") throw new SubmissionError("WRONG_TASK");
  assertUploadAllowed(userId);
  const media = await saveUpload(file, userId, "meal");
  if (!media) throw new SubmissionError("MEDIA_REQUIRED");
  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(filePathFor(media.storageKey));
  } catch {
    throw new SubmissionError("MEDIA_MISSING");
  }
  let registered;
  try {
    registered = await registerVerifiedUpload({
      mediaId: media.id,
      userId,
      enrollmentId: task.enrollment_id,
      taskId: task.task_id,
      kind: "meal",
      mime: media.mime,
      buffer,
    });
  } catch (error) {
    throw uploadFailure(error);
  }
  const submissionId = createSubmission(task, note, null);
  attachMedia(submissionId, media.id);
  attachUploadToSubmission(registered.uploadId, submissionId);
  await analyzeFoodSubmission(submissionId);
  return { submissionId, media };
}

export async function uploadWorkoutProof(
  userId: string,
  taskId: string,
  file: File,
  declared: { sets: number; reps: number },
  note: string | null
) {
  const task = requireOpenTask(userId, taskId);
  if (task.kind !== "workout") throw new SubmissionError("WRONG_TASK");
  assertUploadAllowed(userId);
  const media = await saveUpload(file, userId, "workout");
  if (!media) throw new SubmissionError("MEDIA_REQUIRED");
  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(filePathFor(media.storageKey));
  } catch {
    throw new SubmissionError("MEDIA_MISSING");
  }
  let registered;
  try {
    registered = await registerVerifiedUpload({
      mediaId: media.id,
      userId,
      enrollmentId: task.enrollment_id,
      taskId: task.task_id,
      kind: "workout",
      mime: media.mime,
      buffer,
    });
  } catch (error) {
    throw uploadFailure(error);
  }
  const submissionId = createSubmission(task, note, declared);
  attachMedia(submissionId, media.id);
  attachUploadToSubmission(registered.uploadId, submissionId);
  const result = await analyzeWorkoutSubmission(submissionId);
  if (result.verified) {
    const now = nowIso();
    run(`UPDATE task_submissions SET status = 'Approved', reviewed_at = ? WHERE id = ?`, now, submissionId);
    run(
      `UPDATE daily_tasks SET status = 'Approved', updated_at = ?, reviewed_at = ? WHERE id = ?`,
      now,
      now,
      task.task_id
    );
    refreshDayRecord(task.enrollment_id, task.day_index);
  }
  return { submissionId, media, verdict: result.verified ? "Verified" : "Needs Review" };
}

/* -------------------------------------------------------------------------- */
/* Admin review                                                               */
/* -------------------------------------------------------------------------- */

export function reviewSubmission(
  adminId: string,
  submissionId: string,
  decision: "Approved" | "Rejected",
  note: string | null
) {
  const sub = get<{
    id: string;
    task_id: string;
    user_id: string;
    attempt: number;
  }>(`SELECT id, task_id, user_id, attempt FROM task_submissions WHERE id = ?`, submissionId);
  if (!sub) throw new SubmissionError("NOT_FOUND");
  if (sub.attempt !== latestSubmission(sub.task_id)?.attempt) {
    throw new SubmissionError("STALE_SUBMISSION");
  }
  const task = get<{ id: string; enrollment_id: string; day_index: number; title_en: string; title_ar: string; status: string }>(
    `SELECT id, enrollment_id, day_index, title_en, title_ar, status FROM daily_tasks WHERE id = ?`,
    sub.task_id
  );
  if (!task) throw new SubmissionError("NOT_FOUND");
  if (task.status === "Approved" && decision === "Approved") {
    throw new SubmissionError("ALREADY_APPROVED");
  }
  const now = nowIso();
  run(
    `UPDATE task_submissions SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?`,
    decision,
    now,
    adminId,
    note,
    submissionId
  );
  run(
    `UPDATE daily_tasks SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
      WHERE id = ?`,
    decision,
    adminId,
    now,
    note,
    now,
    task.id
  );
  refreshDayRecord(task.enrollment_id, task.day_index);
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: `task.${decision.toLowerCase()}`,
    entity: "daily_tasks",
    entityId: task.id,
    meta: { submissionId, note },
  });
  notify(sub.user_id, {
    type: `task_${decision.toLowerCase()}`,
    en: {
      title: decision === "Approved" ? "Task approved" : "Task rejected",
      body: note || (decision === "Approved" ? "Your proof was accepted." : "Please review and resubmit."),
    },
    ar: {
      title: decision === "Approved" ? "تم اعتماد المهمة" : "تم رفض المهمة",
      body: note || (decision === "Approved" ? "تم قبول التوثيق." : "يرجى المراجعة وإعادة الإرسال."),
    },
    link: "/plan",
    dedupeKey: `review:${submissionId}:${decision}`,
  });

  const job = jobForSubmission(submissionId);
  setVerificationOutcome(submissionId, decision === "Approved" ? "Verified" : "Rejected");
  if (job) {
    recordVerificationReview({
      jobId: job.id,
      submissionId,
      reviewerId: adminId,
      decision,
      previousStatus: job.status,
      newStatus: decision === "Approved" ? "Verified" : "Rejected",
      note,
    });
  }
  return { status: decision };
}

/** Sends a submission back to the client with an explicit request for new proof. */
export function requestNewPhoto(adminId: string, submissionId: string, note: string | null) {
  const sub = get<{ id: string; task_id: string; user_id: string }>(
    `SELECT id, task_id, user_id FROM task_submissions WHERE id = ?`,
    submissionId
  );
  if (!sub) throw new SubmissionError("NOT_FOUND");
  const task = get<{
    id: string;
    enrollment_id: string;
    day_index: number;
    status: string;
    title_en: string;
    title_ar: string;
  }>(
    `SELECT id, enrollment_id, day_index, status, title_en, title_ar FROM daily_tasks WHERE id = ?`,
    sub.task_id
  );
  if (!task) throw new SubmissionError("NOT_FOUND");
  if (task.status === "Approved") throw new SubmissionError("ALREADY_APPROVED");
  const job = jobForSubmission(submissionId);
  const now = nowIso();
  run(
    `UPDATE task_submissions SET status = 'Rejected', reviewed_at = ?, reviewed_by = ?, review_note = ?
      WHERE id = ?`,
    now,
    adminId,
    note,
    submissionId
  );
  run(
    `UPDATE daily_tasks SET status = 'Rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?,
       updated_at = ? WHERE id = ?`,
    adminId,
    now,
    note,
    now,
    task.id
  );
  setVerificationOutcome(submissionId, "Rejected", { error: "new_photo_requested" });
  recordVerificationReview({
    jobId: job?.id ?? null,
    submissionId,
    reviewerId: adminId,
    decision: "Request New Photo",
    previousStatus: job?.status ?? null,
    newStatus: "Rejected",
    note,
  });
  refreshDayRecord(task.enrollment_id, task.day_index);
  notify(sub.user_id, {
    type: "task_new_photo",
    en: {
      title: "New photo requested",
      body: note || "Please upload a clearer photo or video for this task.",
    },
    ar: {
      title: "مطلوب صورة جديدة",
      body: note || "يرجى رفع صورة أو فيديو أوضح لهذه المهمة.",
    },
    link: "/plan",
    dedupeKey: `new-photo:${submissionId}`,
  });
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: "task.new_photo_requested",
    entity: "daily_tasks",
    entityId: task.id,
    meta: { submissionId, note },
  });
  return { status: "Rejected" as const };
}

export function submissionDetail(submissionId: string) {
  const sub = get<{
    id: string;
    task_id: string;
    user_id: string;
    attempt: number;
    status: string;
    note: string | null;
    declared: string | null;
    submitted_at: string;
    reviewed_at: string | null;
    review_note: string | null;
    task_title_en: string;
    task_title_ar: string;
    day_index: number;
    task_date: string;
    kind: string;
    enrollment_id: string;
    user_email: string;
    user_name: string | null;
  }>(
    `SELECT s.id, s.task_id, s.user_id, s.attempt, s.status, s.note, s.declared, s.submitted_at,
            s.reviewed_at, s.review_note, t.title_en AS task_title_en, t.title_ar AS task_title_ar,
            t.day_index, t.task_date, t.kind, t.enrollment_id, u.email AS user_email,
            p.full_name AS user_name
       FROM task_submissions s
       JOIN daily_tasks t ON t.id = s.task_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE s.id = ?`,
    submissionId
  );
  return sub;
}

export function mediaUrlsFor(submissionId: string) {
  return submissionMedia(submissionId).map((m) => ({
    ...m,
    url: signedUrl(m.id),
  }));
}

export { roundMacros };
