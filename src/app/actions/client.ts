"use server";

import { redirect } from "next/navigation";
import { all, audit, get, nowIso, run, tx, uid } from "@/lib/db";
import { assertSameOrigin, destroySession, hashPassword, requireClient, verifyPassword } from "@/lib/auth";
import {
  createPaymentIntent,
  paymentProvider,
  paymentProviderIsConfigured,
  requestRefund,
} from "@/lib/payments";
import { deleteAllUserMedia, deleteMedia, saveUpload } from "@/lib/storage";
import {
  SubmissionError,
  confirmMealActual,
  logHabit,
  sanitizeItems,
  uploadWorkoutProof,
} from "@/lib/submissions";
import { activateEnrollment, getLatestEnrollment, getLiveEnrollment, todayIso, type Enrollment } from "@/lib/plans";
import { markAllRead } from "@/lib/notifications";
import { taskContext } from "@/lib/submissions";
import { refreshDayRecord } from "@/lib/adherence";

const int = (v: FormDataEntryValue | null, fallback: number | null = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};
const str = (v: FormDataEntryValue | null, max = 500) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function fail(path: string, code: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}e=${code}`);
}

function ok(path: string, code: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}msg=${code}`);
}

/* ------------------------------ enrollment ------------------------------- */

export async function completeTaskAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const taskId = str(formData.get("taskId"), 40);
  const task = taskContext(user.id, taskId);
  if (!task || (task.kind !== "workout" && task.kind !== "meal")) fail("/dashboard", "not_found");
  if (task.enrollment_status !== "active" || task.task_date !== todayIso()) fail(`/plan/${task.kind === "meal" ? "meal" : "workout"}/${taskId}`, "day_closed");
  if (task.status === "Approved") redirect(`/plan/${task.kind === "meal" ? "meal" : "workout"}/${taskId}`);
  run(`UPDATE daily_tasks SET status = 'Approved', updated_at = ?, reviewed_at = ? WHERE id = ?`, nowIso(), nowIso(), taskId);
  refreshDayRecord(task.enrollment_id, task.day_index);
  audit({ actorId: user.id, actorRole: "client", action: "task.completed", entity: "daily_tasks", entityId: taskId });
  redirect(`/plan/${task.kind === "meal" ? "meal" : "workout"}/${taskId}?msg=completed`);
}

export async function startChallengeAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const challengeId = str(formData.get("challengeId"), 40);
  if (!user.assessmentCompletedAt) redirect("/assessment");

  const live = getLiveEnrollment(user.id);
  if (live) {
    if (live.status === "awaiting_payment") activateEnrollment(live.id, user.id, "client");
    redirect("/plan");
  }

  const challenge = get<{
    id: string;
    level_id: string;
    duration_days: number;
    status: string;
  }>(`SELECT id, level_id, duration_days, status FROM challenges WHERE id = ?`, challengeId);
  if (!challenge || challenge.status !== "open") fail("/challenges", "unavailable");

  const now = nowIso();
  const id = uid("enr");
  const profile = get<{ current_weight_kg: number | null }>(
    `SELECT current_weight_kg FROM user_profiles WHERE user_id = ?`,
    user.id
  );
  run(
    `INSERT INTO challenge_enrollments (id, user_id, challenge_id, level_id, status, duration_days,
       initial_weight_kg, created_at, updated_at) VALUES (?,?,?,?,'awaiting_payment',?,?,?,?)`,
    id,
    user.id,
    challenge.id,
    challenge.level_id,
    challenge.duration_days,
    profile?.current_weight_kg ?? null,
    now,
    now
  );
  activateEnrollment(id, user.id, "client");
  audit({
    actorId: user.id,
    actorRole: "client",
    action: "enrollment.created",
    entity: "challenge_enrollments",
    entityId: id,
    meta: { challengeId },
  });
  redirect("/plan");
}

export async function selectCheckoutPaymentAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  const paymentMethod = str(formData.get("paymentMethod"), 32);
  const back = `/checkout?enrollment=${encodeURIComponent(enrollmentId)}`;
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ? AND user_id = ?`,
    enrollmentId,
    user.id
  );
  const payment = get<{
    id: string;
    status: string;
    payment_method: string;
    payment_proof_media_id: string | null;
  }>(
    `SELECT id, status, payment_method, payment_proof_media_id
       FROM payments WHERE enrollment_id = ? AND user_id = ?`,
    enrollmentId,
    user.id
  );
  if (!enrollment || enrollment.status !== "awaiting_payment" || !payment || payment.status !== "pending") {
    fail(back, "payment_unavailable");
  }

  if (paymentMethod === "instapay" || paymentMethod === "western_union") {
    if (paymentMethod === "instapay" && !process.env.INSTAPAY_RECIPIENT_PHONE?.trim()) {
      fail(back, "manual_payment_not_configured");
    }
    if (payment.payment_method !== paymentMethod && payment.payment_proof_media_id) {
      deleteMedia(payment.payment_proof_media_id);
    }
    run(
      `UPDATE payments SET provider = 'manual', payment_method = ?,
         provider_ref = NULL, payment_url = NULL WHERE id = ? AND status = 'pending'`,
      paymentMethod,
      payment.id
    );
    audit({
      actorId: user.id,
      actorRole: "client",
      action: "payment.method_selected",
      entity: "payments",
      entityId: payment.id,
      meta: { method: paymentMethod },
    });
    redirect(back);
  }

  if (paymentMethod !== "visa") {
    fail(back, "payment_method_invalid");
  }
  if (paymentProvider().name !== "paymob" || !paymentProviderIsConfigured()) {
    fail(back, "payment_setup");
  }
  let redirectUrl: string | undefined;
  try {
    const intent = await createPaymentIntent(enrollment, "visa");
    redirectUrl = intent.redirectUrl;
  } catch (error) {
    console.error("Checkout payment method selection failed", error);
    fail(back, "payment_method_failed");
  }
  if (!redirectUrl) fail(back, "payment_url_missing");
  if (payment.payment_method !== "visa" && payment.payment_proof_media_id) {
    deleteMedia(payment.payment_proof_media_id);
  }
  audit({
    actorId: user.id,
    actorRole: "client",
    action: "payment.method_selected",
    entity: "payments",
    entityId: payment.id,
    meta: { method: paymentMethod },
  });
  redirect(redirectUrl);
}

export async function uploadPaymentProofAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  const back = `/checkout?enrollment=${encodeURIComponent(enrollmentId)}`;
  const fileValue = formData.get("proof");
  const file = fileValue instanceof File ? fileValue : null;
  const enrollment = get<{ status: string }>(
    `SELECT status FROM challenge_enrollments WHERE id = ? AND user_id = ?`,
    enrollmentId,
    user.id
  );
  const payment = get<{
    id: string;
    status: string;
    payment_method: string;
    payment_proof_media_id: string | null;
  }>(
    `SELECT id, status, payment_method, payment_proof_media_id FROM payments
      WHERE enrollment_id = ? AND user_id = ?`,
    enrollmentId,
    user.id
  );
  if (
    !enrollment ||
    enrollment.status !== "awaiting_payment" ||
    !payment ||
    payment.status !== "pending" ||
    (payment.payment_method !== "instapay" && payment.payment_method !== "western_union")
  ) {
    fail(back, "payment_unavailable");
  }
  if (!file || !file.size) fail(back, "proof_required");
  if (!file.type.startsWith("image/")) fail(back, "proof_image_only");

  let media: Awaited<ReturnType<typeof saveUpload>>;
  try {
    media = await saveUpload(file, user.id, "progress");
  } catch (error) {
    if (error instanceof Error && error.message === "IMAGE_TOO_LARGE") {
      fail(back, "proof_too_large");
    }
    if (error instanceof Error && error.message === "UNSUPPORTED_TYPE") {
      fail(back, "proof_image_only");
    }
    throw error;
  }
  if (!media) fail(back, "proof_required");

  const result = run(
    `UPDATE payments SET payment_proof_media_id = ?
      WHERE id = ? AND status = 'pending' AND payment_method = ?`,
    media.id,
    payment.id,
    payment.payment_method
  );
  if (result.changes !== 1) {
    deleteMedia(media.id);
    fail(back, "payment_unavailable");
  }
  if (payment.payment_proof_media_id) deleteMedia(payment.payment_proof_media_id);
  audit({
    actorId: user.id,
    actorRole: "client",
    action: "payment.proof_uploaded",
    entity: "payments",
    entityId: payment.id,
    meta: { method: payment.payment_method, mediaId: media.id },
  });
  ok(back, "proof_received");
}

/* -------------------------------- meals ---------------------------------- */

export async function confirmMealAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const submissionId = str(formData.get("submissionId"), 40);
  const taskId = str(formData.get("taskId"), 40);
  const note = str(formData.get("note"), 500) || null;
  const names = formData.getAll("itemName").map((v) => String(v));
  const grams = formData.getAll("itemGrams");
  const calories = formData.getAll("itemCalories");
  const protein = formData.getAll("itemProtein");
  const carbs = formData.getAll("itemCarbs");
  const fat = formData.getAll("itemFat");
  const items = names
    .map((name, index) => ({
      name,
      grams: Number(grams[index]),
      calories: Number(calories[index]),
      protein: Number(protein[index]),
      carbs: Number(carbs[index]),
      fat: Number(fat[index]),
    }))
    .filter((i) => i.name.trim().length > 0);
  const clean = sanitizeItems(items);
  const back = `/plan/meal/${taskId}`;
  if (clean.length === 0) fail(back, "items_required");
  let autoApproved = false;
  try {
    const result = confirmMealActual(user.id, submissionId, clean, note);
    autoApproved = result.autoApprove;
  } catch (error) {
    const code = error instanceof SubmissionError ? error.code : "failed";
    fail(back, code.toLowerCase());
  }
  ok(back, autoApproved ? "approved" : "review");
}

/* ------------------------------- workouts -------------------------------- */

export async function uploadWorkoutAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const taskId = str(formData.get("taskId"), 40);
  const file = formData.get("proof") as File | null;
  const note = str(formData.get("note"), 500) || null;
  const sets = int(formData.get("sets"), 0) ?? 0;
  const reps = int(formData.get("reps"), 0) ?? 0;
  const back = `/plan/workout/${taskId}`;
  if (!file || !file.size) fail(back, "media_required");
  if (sets < 1 || sets > 30 || reps < 1 || reps > 500) fail(back, "numbers");
  try {
    await uploadWorkoutProof(user.id, taskId, file!, { sets, reps }, note);
  } catch (error) {
    const code = error instanceof SubmissionError ? error.code : "upload_failed";
    fail(back, code.toLowerCase());
  }
  ok(back, "submitted");
}

/* -------------------------------- habits --------------------------------- */

function upsertProgress(
  enrollmentId: string,
  userId: string,
  dayIndex: number,
  patch: { weight?: number | null; water?: number | null; activity?: number | null; notes?: string | null }
) {
  const today = todayIso();
  const existing = get<{ id: string }>(
    `SELECT id FROM progress_records WHERE enrollment_id = ? AND recorded_on = ?`,
    enrollmentId,
    today
  );
  if (existing) {
    run(
      `UPDATE progress_records SET weight_kg = COALESCE(?, weight_kg),
         water_ml = COALESCE(?, water_ml), activity_min = COALESCE(?, activity_min),
         notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`,
      patch.weight ?? null,
      patch.water ?? null,
      patch.activity ?? null,
      patch.notes ?? null,
      nowIso(),
      existing.id
    );
  } else {
    run(
      `INSERT INTO progress_records (id, enrollment_id, user_id, recorded_on, day_index, weight_kg,
         water_ml, activity_min, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      uid("prg"),
      enrollmentId,
      userId,
      today,
      dayIndex,
      patch.weight ?? null,
      patch.water ?? null,
      patch.activity ?? null,
      patch.notes ?? null,
      nowIso(),
      nowIso()
    );
  }
}

export async function logHabitAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const taskId = str(formData.get("taskId"), 40);
  const habit = str(formData.get("habit"), 20);
  const dayIndex = int(formData.get("dayIndex"), 1) ?? 1;
  const back = `/plan?day=${dayIndex}`;

  const task = get<{
    id: string;
    enrollment_id: string;
    day_index: number;
    kind: string;
    habit_key: string | null;
    status: string;
    task_date: string;
  }>(
    `SELECT t.id, t.enrollment_id, t.day_index, t.kind, t.habit_key, t.status, t.task_date
       FROM daily_tasks t JOIN challenge_enrollments e ON e.id = t.enrollment_id
      WHERE t.id = ? AND e.user_id = ?`,
    taskId,
    user.id
  );
  if (!task || task.kind !== "habit") fail(back, "invalid");
  if (task!.task_date !== todayIso()) fail(back, "day_closed");

  let declared: Record<string, unknown> = {};
  let patch: Parameters<typeof upsertProgress>[3] = {};
  if (habit === "water") {
    const ml = int(formData.get("water"), 0) ?? 0;
    if (ml < 100 || ml > 8000) fail(back, "invalid_value");
    declared = { water_ml: ml };
    patch = { water: ml };
  } else if (habit === "activity") {
    const minutes = int(formData.get("activity"), 0) ?? 0;
    if (minutes < 1 || minutes > 600) fail(back, "invalid_value");
    declared = { activity_min: minutes };
    patch = { activity: minutes };
  } else if (habit === "weight") {
    const weight = Number(formData.get("weight"));
    if (!Number.isFinite(weight) || weight < 30 || weight > 350) fail(back, "invalid_value");
    declared = { weight_kg: Math.round(weight * 10) / 10 };
    patch = { weight: Math.round(weight * 10) / 10 };
  } else if (habit === "notes") {
    const notes = str(formData.get("notes"), 1000);
    if (!notes) fail(back, "invalid_value");
    declared = { notes };
    patch = { notes };
  } else {
    fail(back, "invalid");
  }

  try {
    logHabit(user.id, taskId, null, declared);
  } catch (error) {
    const code = error instanceof SubmissionError ? error.code : "failed";
    fail(back, code.toLowerCase());
  }
  upsertProgress(task!.enrollment_id, user.id, task!.day_index, patch);
  if (patch.weight) {
    run(
      `UPDATE user_profiles SET current_weight_kg = ?, updated_at = ? WHERE user_id = ?`,
      patch.weight,
      nowIso(),
      user.id
    );
  }
  ok(back, "habit_saved");
}

export async function logWeightAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const weight = Number(formData.get("weight"));
  if (!Number.isFinite(weight) || weight < 30 || weight > 350) fail("/progress", "invalid_value");
  const enrollment = getLiveEnrollment(user.id);
  if (!enrollment) fail("/progress", "no_challenge");
  const today = todayIso();
  const weightTask = get<{ id: string; status: string; day_index: number }>(
    `SELECT id, status, day_index FROM daily_tasks
      WHERE enrollment_id = ? AND task_date = ? AND habit_key = 'weight'`,
    enrollment!.id,
    today
  );
  if (weightTask && weightTask.status !== "Approved") {
    logHabit(user.id, weightTask.id, null, { weight_kg: Math.round(weight * 10) / 10 });
  }
  run(
    `UPDATE user_profiles SET current_weight_kg = ?, updated_at = ? WHERE user_id = ?`,
    Math.round(weight * 10) / 10,
    nowIso(),
    user.id
  );
  upsertProgress(enrollment!.id, user.id, weightTask?.day_index ?? 1, { weight });
  ok("/progress", "weight_saved");
}

export async function uploadProgressPhotoAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const enrollment = getLiveEnrollment(user.id) ?? getLatestEnrollment(user.id);
  if (!enrollment) fail("/progress", "no_challenge");
  const kind = str(formData.get("kind"), 20) || "progress";
  const file = formData.get("photo") as File | null;
  if (!file || !file.size) fail("/progress", "photo_required");
  const media = await saveUpload(file!, user.id, "progress");
  if (!media) fail("/progress", "photo_required");
  run(
    `INSERT INTO progress_photos (id, user_id, enrollment_id, kind, media_id, captured_on, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    uid("pp"),
    user.id,
    enrollment!.id,
    kind,
    media!.id,
    todayIso(),
    nowIso()
  );
  ok("/progress", "photo_saved");
}

/* -------------------------------- refund --------------------------------- */

export async function requestRefundAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const enrollmentId = str(formData.get("enrollmentId"), 40);
  try {
    requestRefund(user.id, enrollmentId);
  } catch (error) {
    const code = error instanceof Error ? error.message : "failed";
    fail("/refund", code.toLowerCase());
  }
  ok("/refund", "requested");
}

/* -------------------------------- profile -------------------------------- */

export async function updateProfileAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const fullName = str(formData.get("fullName"), 120);
  const phone = str(formData.get("phone"), 40);
  const age = int(formData.get("age"));
  const gender = str(formData.get("gender"), 10);
  const height = Number(formData.get("height"));
  const weight = Number(formData.get("currentWeight"));
  const targetWeight = Number(formData.get("targetWeight"));
  const goal = str(formData.get("goal"), 30);
  const experience = str(formData.get("experience"), 20);
  const activity = str(formData.get("activity"), 20);
  const foodPrefs = str(formData.get("foodPrefs"), 500);
  const allergies = str(formData.get("allergies"), 500);
  const equipment = formData.getAll("equipment").map(String).join(",").slice(0, 300);
  const trainingDays = formData.getAll("trainingDays").map(String).join(",").slice(0, 120);

  if (!fullName) fail("/profile", "name");
  if (!height || height < 120 || height > 230) fail("/profile", "height");
  if (!weight || weight < 35 || weight > 300) fail("/profile", "weight");

  run(
    `UPDATE user_profiles SET full_name = ?, phone = ?, age = ?, gender = ?, height_cm = ?,
       current_weight_kg = ?, target_weight_kg = ?, fitness_goal = ?, experience = ?,
       equipment = ?, training_days = ?, activity_level = ?, food_preferences = ?, allergies = ?,
       updated_at = ? WHERE user_id = ?`,
    fullName,
    phone || null,
    age,
    gender || null,
    height,
    weight,
    Number.isFinite(targetWeight) && targetWeight > 0 ? targetWeight : null,
    goal || null,
    experience || null,
    equipment,
    trainingDays,
    activity || null,
    foodPrefs || null,
    allergies || null,
    nowIso(),
    user.id
  );
  audit({ actorId: user.id, actorRole: "client", action: "profile.updated", entity: "user_profiles", entityId: user.id });
  ok("/profile", "saved");
}

export async function changePasswordAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const row = get<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = ?`, user.id);
  if (!row || !verifyPassword(current, row.password_hash)) fail("/profile", "wrong_password");
  if (next.length < 8) fail("/profile", "weak");
  run(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, hashPassword(next), nowIso(), user.id);
  audit({ actorId: user.id, actorRole: "client", action: "password.changed", entity: "users", entityId: user.id });
  ok("/profile", "password_changed");
}

export async function deleteAccountAction(formData: FormData) {
  await assertSameOrigin();
  const user = await requireClient();
  const confirm = String(formData.get("confirm") ?? "");
  if (confirm !== "DELETE") fail("/profile", "confirm_delete");
  tx(() => {
    deleteAllUserMedia(user.id);
    run(`DELETE FROM users WHERE id = ?`, user.id);
  });
  audit({ actorId: null, actorRole: "system", action: "account.deleted", entity: "users", entityId: user.id });
  await destroySession();
  redirect("/");
}

export async function markNotificationsReadAction() {
  const user = await requireClient();
  markAllRead(user.id);
  redirect("/notifications");
}

