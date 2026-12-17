"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { all, audit, get, nowIso, run, uid } from "@/lib/db";
import { assertSameOrigin, requireAdmin } from "@/lib/auth";
import {
  closeEnrollment,
  decideRefund,
  markPaymentFailed,
  markPaymentPaid,
  recordRefundTransaction,
} from "@/lib/payments";
import { activateEnrollment } from "@/lib/plans";
import { requestNewPhoto, reviewSubmission } from "@/lib/submissions";

const str = (v: FormDataEntryValue | null, max = 500) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const int = (v: FormDataEntryValue | null, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};
const dec = (v: FormDataEntryValue | null, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : fallback;
};

function back(formData: FormData, fallback: string, code: string): never {
  const raw = str(formData.get("back"), 300);
  const path = raw.startsWith("/admin") ? raw : fallback;
  redirect(`${path}${path.includes("?") ? "&" : "?"}msg=${code}`);
}

function guardBack(formData: FormData, fallback: string, error: string): never {
  const raw = str(formData.get("back"), 300);
  const path = raw.startsWith("/admin") ? raw : fallback;
  redirect(`${path}${path.includes("?") ? "&" : "?"}e=${error}`);
}

/* -------------------------------- payments -------------------------------- */

export async function confirmPaymentAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const paymentId = str(formData.get("paymentId"), 40);
  const reference = str(formData.get("reference"), 120) || null;
  const payment = get<{ enrollment_id: string; status: string }>(
    `SELECT enrollment_id, status FROM payments WHERE id = ?`,
    paymentId
  );
  if (!payment) guardBack(formData, "/admin/payments", "not_found");
  markPaymentPaid(admin.id, paymentId, reference);
  if (payment!.status !== "paid") {
    const enrollment = get<{ status: string }>(
      `SELECT status FROM challenge_enrollments WHERE id = ?`,
      payment!.enrollment_id
    );
    if (enrollment?.status === "awaiting_payment") {
      activateEnrollment(payment!.enrollment_id, admin.id, "admin");
    }
  }
  back(formData, "/admin/payments", "confirmed");
}

export async function failPaymentAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const paymentId = str(formData.get("paymentId"), 40);
  markPaymentFailed(admin.id, paymentId);
  back(formData, "/admin/payments", "failed");
}

/* ------------------------------- enrollment ------------------------------- */

export async function activateEnrollmentAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  const enrollment = get<{ status: string; user_id: string }>(
    `SELECT status, user_id FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment) guardBack(formData, "/admin/users", "not_found");
  if (enrollment!.status === "active" || enrollment!.status === "completed") {
    back(formData, "/admin/users", "already");
  }
  activateEnrollment(enrollmentId, admin.id, "admin");
  back(formData, `/admin/users/${enrollment!.user_id}`, "activated");
}

export async function closeEnrollmentAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  const enrollment = get<{ user_id: string }>(
    `SELECT user_id FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment) guardBack(formData, "/admin/users", "not_found");
  closeEnrollment(admin.id, enrollmentId);
  back(formData, `/admin/users/${enrollment!.user_id}`, "closed");
}

export async function adjustPointsAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  const delta = dec(formData.get("delta"), 0);
  const reason = str(formData.get("reason"), 500);
  if (!reason) guardBack(formData, "/admin/users", "reason_required");
  if (delta === 0 || delta < -100 || delta > 100) guardBack(formData, "/admin/users", "invalid_delta");
  const enrollment = get<{ user_id: string; closed_at: string | null }>(
    `SELECT user_id, closed_at FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment) guardBack(formData, "/admin/users", "not_found");
  run(
    `INSERT INTO score_adjustments (id, enrollment_id, points_delta, reason, admin_id, created_at)
     VALUES (?,?,?,?,?,?)`,
    uid("adj"),
    enrollmentId,
    delta,
    reason,
    admin.id,
    nowIso()
  );
  if (enrollment!.closed_at) {
    const row = get<{ final_score: number | null }>(
      `SELECT final_score FROM challenge_enrollments WHERE id = ?`,
      enrollmentId
    );
    const next = Math.max(0, Math.min(100, (row?.final_score ?? 0) + delta));
    run(`UPDATE challenge_enrollments SET final_score = ?, updated_at = ? WHERE id = ?`, next, nowIso(), enrollmentId);
  }
  audit({
    actorId: admin.id,
    actorRole: "admin",
    action: "score.adjusted",
    entity: "challenge_enrollments",
    entityId: enrollmentId,
    meta: { delta, reason },
  });
  back(formData, `/admin/users/${enrollment!.user_id}`, "adjusted");
}

/* -------------------------------- reviews -------------------------------- */

export async function reviewSubmissionAdminAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const submissionId = str(formData.get("submissionId"), 40);
  const decision = str(formData.get("decision"), 20);
  const note = str(formData.get("note"), 600) || null;
  if (decision !== "Approved" && decision !== "Rejected") guardBack(formData, "/admin/reviews", "invalid");
  try {
    reviewSubmission(admin.id, submissionId, decision as "Approved" | "Rejected", note);
  } catch (error) {
    guardBack(formData, "/admin/reviews", (error as Error).message.toLowerCase());
  }
  back(formData, "/admin/reviews", decision === "Approved" ? "approved" : "rejected");
}

export async function requestNewPhotoAdminAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const submissionId = str(formData.get("submissionId"), 40);
  const note = str(formData.get("note"), 600) || null;
  try {
    requestNewPhoto(admin.id, submissionId, note);
  } catch (error) {
    guardBack(formData, "/admin/reviews", (error as Error).message.toLowerCase());
  }
  back(formData, "/admin/reviews", "new_photo");
}

/* ------------------------------- programs -------------------------------- */

export async function updateLevelAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("levelId"), 40);
  const nameEn = str(formData.get("nameEn"), 120);
  const nameAr = str(formData.get("nameAr"), 120);
  const descEn = str(formData.get("descEn"), 500);
  const descAr = str(formData.get("descAr"), 500);
  const weekly = int(formData.get("weekly"), 3);
  if (!nameEn || !nameAr) guardBack(formData, "/admin/programs", "required");
  run(
    `UPDATE fitness_levels SET name_en = ?, name_ar = ?, description_en = ?, description_ar = ?,
       weekly_training_days = ?, updated_at = ? WHERE id = ?`,
    nameEn,
    nameAr,
    descEn,
    descAr,
    Math.max(1, Math.min(7, weekly)),
    nowIso(),
    id
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "level.updated", entity: "fitness_levels", entityId: id });
  back(formData, "/admin/programs", "saved");
}

export async function updateChallengeAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("challengeId"), 40);
  const titleEn = str(formData.get("titleEn"), 120);
  const titleAr = str(formData.get("titleAr"), 120);
  const priceRaw = Number(formData.get("price"));
  const price = Number.isFinite(priceRaw) ? Math.round(priceRaw * 100) : -1;
  const threshold = dec(formData.get("threshold"), 80);
  const status = str(formData.get("status"), 20);
  if (!titleEn || !titleAr) guardBack(formData, "/admin/programs", "required");
  if (price < 0) guardBack(formData, "/admin/programs", "invalid");
  if (threshold < 1 || threshold > 100) guardBack(formData, "/admin/programs", "invalid");
  run(
    `UPDATE challenges SET title_en = ?, title_ar = ?, price_cents = ?, refund_threshold_pct = ?,
       status = ?, updated_at = ? WHERE id = ?`,
    titleEn,
    titleAr,
    price,
    threshold,
    status === "closed" ? "closed" : "open",
    nowIso(),
    id
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "challenge.updated", entity: "challenges", entityId: id });
  back(formData, "/admin/programs", "saved");
}

export async function updateWeightsAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const workout = dec(formData.get("workout"), 40);
  const nutrition = dec(formData.get("nutrition"), 40);
  const tracking = dec(formData.get("tracking"), 20);
  const autoApprove = dec(formData.get("autoApprove"), 85);
  const minConfidence = dec(formData.get("minConfidence"), 60);
  const interval = int(formData.get("interval"), 7);
  if (workout < 0 || nutrition < 0 || tracking < 0) guardBack(formData, "/admin/settings", "invalid");
  if (Math.abs(workout + nutrition + tracking - 100) > 0.15)
    guardBack(formData, "/admin/settings", "weights");
  if (autoApprove < 50 || autoApprove > 100) guardBack(formData, "/admin/settings", "invalid");
  if (minConfidence < 0 || minConfidence > 100) guardBack(formData, "/admin/settings", "invalid");
  if (interval < 1 || interval > 30) guardBack(formData, "/admin/settings", "invalid");
  run(
    `UPDATE adherence_config SET workout_weight = ?, nutrition_weight = ?, tracking_weight = ?,
       auto_approve_nutrition = ?, min_confidence = ?, weight_check_interval = ?,
       updated_by = ?, updated_at = ? WHERE id = 1`,
    workout,
    nutrition,
    tracking,
    autoApprove,
    minConfidence,
    interval,
    admin.id,
    nowIso()
  );
  audit({
    actorId: admin.id,
    actorRole: "admin",
    action: "settings.weights_updated",
    entity: "adherence_config",
    entityId: "1",
    meta: { workout, nutrition, tracking, autoApprove, minConfidence, interval },
  });
  back(formData, "/admin/settings", "saved");
}

export async function updateWorkoutDayAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("dayId"), 40);
  const titleEn = str(formData.get("titleEn"), 120);
  const titleAr = str(formData.get("titleAr"), 120);
  const focusEn = str(formData.get("focusEn"), 120);
  const focusAr = str(formData.get("focusAr"), 120);
  const rest = formData.get("isRest") === "on" ? 1 : 0;
  const day = get<{ program_id: string }>(`SELECT program_id FROM workout_days WHERE id = ?`, id);
  if (!day) guardBack(formData, "/admin/programs", "not_found");
  run(
    `UPDATE workout_days SET title_en = ?, title_ar = ?, focus_en = ?, focus_ar = ?,
       is_rest_day = ? WHERE id = ?`,
    titleEn || "Session",
    titleAr || "حصة",
    focusEn,
    focusAr,
    rest,
    id
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "workout_day.updated", entity: "workout_days", entityId: id });
  back(formData, `/admin/programs/workout/${day!.program_id}`, "saved");
}

export async function addExerciseAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const dayId = str(formData.get("dayId"), 40);
  const nameEn = str(formData.get("nameEn"), 120);
  const nameAr = str(formData.get("nameAr"), 120);
  if (!nameEn || !nameAr) guardBack(formData, "/admin/programs", "required");
  const day = get<{ program_id: string }>(`SELECT program_id FROM workout_days WHERE id = ?`, dayId);
  if (!day) guardBack(formData, "/admin/programs", "not_found");
  const order = get<{ n: number }>(`SELECT COUNT(*) AS n FROM exercises WHERE workout_day_id = ?`, dayId)?.n ?? 0;
  run(
    `INSERT INTO exercises (id, workout_day_id, name_en, name_ar, sets, reps, rest_seconds,
       video_url, instructions_en, instructions_ar, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    uid("exr"),
    dayId,
    nameEn,
    nameAr,
    Math.max(1, Math.min(20, int(formData.get("sets"), 3))),
    str(formData.get("reps"), 30) || "10-12",
    Math.max(0, Math.min(600, int(formData.get("rest"), 60))),
    str(formData.get("video"), 500) || null,
    str(formData.get("instructionsEn"), 500) || null,
    str(formData.get("instructionsAr"), 500) || null,
    order
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "exercise.created", entity: "workout_days", entityId: dayId });
  back(formData, `/admin/programs/workout/${day!.program_id}`, "saved");
}

export async function updateExerciseAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("exerciseId"), 40);
  const nameEn = str(formData.get("nameEn"), 120);
  const nameAr = str(formData.get("nameAr"), 120);
  const row = get<{ program_id: string }>(
    `SELECT wd.program_id FROM exercises e JOIN workout_days wd ON wd.id = e.workout_day_id WHERE e.id = ?`,
    id
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  run(
    `UPDATE exercises SET name_en = ?, name_ar = ?, sets = ?, reps = ?, rest_seconds = ?,
       video_url = ?, instructions_en = ?, instructions_ar = ? WHERE id = ?`,
    nameEn,
    nameAr,
    Math.max(1, Math.min(20, int(formData.get("sets"), 3))),
    str(formData.get("reps"), 30) || "10-12",
    Math.max(0, Math.min(600, int(formData.get("rest"), 60))),
    str(formData.get("video"), 500) || null,
    str(formData.get("instructionsEn"), 500) || null,
    str(formData.get("instructionsAr"), 500) || null,
    id
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "exercise.updated", entity: "exercises", entityId: id });
  back(formData, `/admin/programs/workout/${row!.program_id}`, "saved");
}

export async function deleteExerciseAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("exerciseId"), 40);
  const row = get<{ program_id: string }>(
    `SELECT wd.program_id FROM exercises e JOIN workout_days wd ON wd.id = e.workout_day_id WHERE e.id = ?`,
    id
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  run(`DELETE FROM exercises WHERE id = ?`, id);
  audit({ actorId: admin.id, actorRole: "admin", action: "exercise.deleted", entity: "exercises", entityId: id });
  back(formData, `/admin/programs/workout/${row!.program_id}`, "deleted");
}

export async function addMealAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const dayId = str(formData.get("dayId"), 40);
  const nameEn = str(formData.get("nameEn"), 120);
  const nameAr = str(formData.get("nameAr"), 120);
  const slot = str(formData.get("slot"), 20);
  if (!nameEn || !nameAr || !["breakfast", "lunch", "dinner", "snack"].includes(slot))
    guardBack(formData, "/admin/programs", "required");
  const day = get<{ program_id: string }>(`SELECT program_id FROM nutrition_days WHERE id = ?`, dayId);
  if (!day) guardBack(formData, "/admin/programs", "not_found");
  const order = get<{ n: number }>(`SELECT COUNT(*) AS n FROM meals WHERE nutrition_day_id = ?`, dayId)?.n ?? 0;
  run(
    `INSERT INTO meals (id, nutrition_day_id, slot, name_en, name_ar, sort_order)
     VALUES (?,?,?,?,?,?)`,
    uid("mel"),
    dayId,
    slot,
    nameEn,
    nameAr,
    order
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "meal.created", entity: "nutrition_days", entityId: dayId });
  back(formData, `/admin/programs/nutrition/${day!.program_id}?day=${str(formData.get("dayNumber"), 5)}`, "saved");
}

export async function deleteMealAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const mealId = str(formData.get("mealId"), 40);
  const row = get<{ program_id: string }>(
    `SELECT nd.program_id FROM meals m JOIN nutrition_days nd ON nd.id = m.nutrition_day_id WHERE m.id = ?`,
    mealId
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  run(`DELETE FROM meals WHERE id = ?`, mealId);
  audit({ actorId: admin.id, actorRole: "admin", action: "meal.deleted", entity: "meals", entityId: mealId });
  back(formData, `/admin/programs/nutrition/${row!.program_id}`, "deleted");
}

export async function addMealItemAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const mealId = str(formData.get("mealId"), 40);
  const nameEn = str(formData.get("nameEn"), 120);
  const nameAr = str(formData.get("nameAr"), 120);
  if (!nameEn || !nameAr) guardBack(formData, "/admin/programs", "required");
  const row = get<{ program_id: string }>(
    `SELECT nd.program_id FROM meals m JOIN nutrition_days nd ON nd.id = m.nutrition_day_id WHERE m.id = ?`,
    mealId
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  const order = get<{ n: number }>(`SELECT COUNT(*) AS n FROM meal_items WHERE meal_id = ?`, mealId)?.n ?? 0;
  run(
    `INSERT INTO meal_items (id, meal_id, name_en, name_ar, grams, unit, calories, protein_g,
       carbs_g, fat_g, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    uid("mit"),
    mealId,
    nameEn,
    nameAr,
    dec(formData.get("grams"), 100),
    "g",
    dec(formData.get("calories"), 0),
    dec(formData.get("protein"), 0),
    dec(formData.get("carbs"), 0),
    dec(formData.get("fat"), 0),
    order
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "meal_item.created", entity: "meals", entityId: mealId });
  back(formData, `/admin/programs/nutrition/${row!.program_id}`, "saved");
}

export async function updateMealItemAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("itemId"), 40);
  const row = get<{ program_id: string }>(
    `SELECT nd.program_id FROM meal_items i JOIN meals m ON m.id = i.meal_id
       JOIN nutrition_days nd ON nd.id = m.nutrition_day_id WHERE i.id = ?`,
    id
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  run(
    `UPDATE meal_items SET name_en = ?, name_ar = ?, grams = ?, calories = ?, protein_g = ?,
       carbs_g = ?, fat_g = ? WHERE id = ?`,
    str(formData.get("nameEn"), 120),
    str(formData.get("nameAr"), 120),
    dec(formData.get("grams"), 100),
    dec(formData.get("calories"), 0),
    dec(formData.get("protein"), 0),
    dec(formData.get("carbs"), 0),
    dec(formData.get("fat"), 0),
    id
  );
  audit({ actorId: admin.id, actorRole: "admin", action: "meal_item.updated", entity: "meal_items", entityId: id });
  back(formData, `/admin/programs/nutrition/${row!.program_id}`, "saved");
}

export async function deleteMealItemAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(formData.get("itemId"), 40);
  const row = get<{ program_id: string }>(
    `SELECT nd.program_id FROM meal_items i JOIN meals m ON m.id = i.meal_id
       JOIN nutrition_days nd ON nd.id = m.nutrition_day_id WHERE i.id = ?`,
    id
  );
  if (!row) guardBack(formData, "/admin/programs", "not_found");
  run(`DELETE FROM meal_items WHERE id = ?`, id);
  audit({ actorId: admin.id, actorRole: "admin", action: "meal_item.deleted", entity: "meal_items", entityId: id });
  back(formData, `/admin/programs/nutrition/${row!.program_id}`, "deleted");
}

/* --------------------------------- refunds -------------------------------- */

export async function decideRefundAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const requestId = str(formData.get("requestId"), 40);
  const decision = str(formData.get("decision"), 20);
  const reason = str(formData.get("reason"), 1000);
  if (decision !== "approved" && decision !== "rejected") guardBack(formData, "/admin/refunds", "invalid");
  try {
    decideRefund(admin.id, requestId, decision as "approved" | "rejected", reason);
  } catch (error) {
    guardBack(formData, "/admin/refunds", (error as Error).message.toLowerCase());
  }
  back(formData, "/admin/refunds", decision);
}

export async function recordRefundAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const requestId = str(formData.get("requestId"), 40);
  const provider = str(formData.get("provider"), 60) || "manual";
  const reference = str(formData.get("reference"), 120) || null;
  const status = str(formData.get("status"), 20);
  const note = str(formData.get("note"), 500) || null;
  if (!["recorded", "processing", "completed"].includes(status)) guardBack(formData, "/admin/refunds", "invalid");
  try {
    recordRefundTransaction(admin.id, requestId, {
      providerName: provider,
      reference,
      status: status as "recorded" | "processing" | "completed",
      note,
    });
  } catch (error) {
    guardBack(formData, "/admin/refunds", (error as Error).message.toLowerCase());
  }
  back(formData, "/admin/refunds", "recorded");
}

export async function userStatusAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const userId = str(formData.get("userId"), 40);
  const status = str(formData.get("status"), 20);
  if (!["active", "suspended"].includes(status)) guardBack(formData, "/admin/users", "invalid");
  if (userId === admin.id) guardBack(formData, "/admin/users", "self");
  run(`UPDATE users SET status = ?, updated_at = ? WHERE id = ? AND role = 'client'`, status, nowIso(), userId);
  audit({ actorId: admin.id, actorRole: "admin", action: `user.${status}`, entity: "users", entityId: userId });
  back(formData, `/admin/users/${userId}`, "saved");
}

export async function logoutEverywhereAction(formData: FormData) {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const userId = str(formData.get("userId"), 40);
  run(`DELETE FROM sessions WHERE user_id = ?`, userId);
  audit({ actorId: admin.id, actorRole: "admin", action: "user.sessions_revoked", entity: "users", entityId: userId });
  back(formData, `/admin/users/${userId}`, "revoked");
}
