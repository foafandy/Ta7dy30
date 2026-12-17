"use server";

import { redirect } from "next/navigation";
import { audit, get, nowIso, run, uid } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { saveUpload } from "@/lib/storage";
import { activateEnrollment, getLiveEnrollment, recommendLevel } from "@/lib/plans";

const num = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const text = (v: FormDataEntryValue | null, max = 300) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

export async function saveAssessmentAction(formData: FormData) {
  const user = await requireClient();

  const fullName = text(formData.get("fullName"), 120) || user.fullName || "";
  const existingPhone = get<{ phone: string | null }>(`SELECT phone FROM user_profiles WHERE user_id = ?`, user.id)?.phone ?? null;
  const phone = text(formData.get("phone"), 40) || existingPhone || "";
  const age = num(formData.get("age"));
  const gender = text(formData.get("gender"), 10);
  const height = num(formData.get("height"));
  const weight = num(formData.get("currentWeight"));
  const targetWeight = num(formData.get("targetWeight"));
  const goal = text(formData.get("goal"), 30);
  const experience = text(formData.get("experience"), 20);
  const activity = text(formData.get("activity"), 20);
  const foodPrefs = text(formData.get("foodPrefs"), 500);
  const allergies = text(formData.get("allergies"), 500);
  const equipment = formData.getAll("equipment").map((e) => String(e)).join(",").slice(0, 300);
  const trainingDays = formData.getAll("trainingDays").map((e) => String(e)).join(",").slice(0, 120);

  if (!fullName) redirect("/assessment?e=name");
  if (!age || age < 14 || age > 90) redirect("/assessment?e=age");
  if (!height || height < 120 || height > 230) redirect("/assessment?e=height");
  if (!weight || weight < 35 || weight > 300) redirect("/assessment?e=weight");
  if (!["male", "female", "other"].includes(gender)) redirect("/assessment?e=gender");
  if (!["fat_loss", "muscle_gain", "recomposition", "general_fitness"].includes(goal))
    redirect("/assessment?e=goal");
  if (!["beginner", "intermediate", "advanced"].includes(experience))
    redirect("/assessment?e=experience");
  if (!["sedentary", "light", "moderate", "high", "very_high"].includes(activity))
    redirect("/assessment?e=activity");
  if (targetWeight !== null && (targetWeight < 35 || targetWeight > 300)) redirect("/assessment?e=weight");

  const front = await saveUpload(formData.get("frontPhoto") as File, user.id, "body_front");
  const side = await saveUpload(formData.get("sidePhoto") as File, user.id, "body_side");
  const back = await saveUpload(formData.get("backPhoto") as File, user.id, "body_back");

  const now = nowIso();
  const bmi = Math.round((weight / Math.pow(height / 100, 2)) * 10) / 10;

  run(
    `UPDATE user_profiles SET full_name = ?, phone = ?, age = ?, gender = ?, height_cm = ?,
       current_weight_kg = ?, target_weight_kg = ?, fitness_goal = ?, experience = ?,
       equipment = ?, training_days = ?, activity_level = ?, food_preferences = ?, allergies = ?,
       assessment_completed_at = ?, updated_at = ? WHERE user_id = ?`,
    fullName,
    phone || null,
    age,
    gender,
    height,
    weight,
    targetWeight,
    goal,
    experience,
    equipment,
    trainingDays,
    activity,
    foodPrefs || null,
    allergies || null,
    now,
    now,
    user.id
  );

  const existing = get<{ id: string }>(
    `SELECT id FROM body_assessments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    user.id
  );
  if (existing) {
    run(
      `UPDATE body_assessments SET weight_kg = ?, height_cm = ?, bmi = ?, front_media_id = ?
        WHERE id = ?`,
      weight,
      height,
      bmi,
      front?.id ?? null,
      existing.id
    );
  } else {
    run(
      `INSERT INTO body_assessments (id, user_id, weight_kg, height_cm, bmi, front_media_id,
         side_media_id, back_media_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      uid("asm"),
      user.id,
      weight,
      height,
      bmi,
      front?.id ?? null,
      side?.id ?? null,
      back?.id ?? null,
      now
    );
  }

  audit({
    actorId: user.id,
    actorRole: "client",
    action: "assessment.saved",
    entity: "user_profiles",
    entityId: user.id,
    meta: { goal, experience, bmi },
  });

  const level = recommendLevel({ experience, fitness_goal: goal });
  const liveEnrollment = getLiveEnrollment(user.id);
  if (liveEnrollment) {
    if (liveEnrollment.status === "awaiting_payment") activateEnrollment(liveEnrollment.id, user.id, "client");
    redirect("/plan");
  }
  const challenge = get<{ id: string; level_id: string; duration_days: number }>(
    `SELECT c.id, c.level_id, c.duration_days
       FROM challenges c JOIN fitness_levels l ON l.id = c.level_id
      WHERE l.code = ? AND l.active = 1 AND c.status = 'open'
      ORDER BY c.created_at DESC LIMIT 1`,
    level
  );
  if (!challenge) redirect("/assessment?e=challenge_unavailable");
  const enrollmentId = uid("enr");
  run(
    `INSERT INTO challenge_enrollments (id, user_id, challenge_id, level_id, status, duration_days,
       initial_weight_kg, created_at, updated_at) VALUES (?,?,?,?,'awaiting_payment',?,?,?,?)`,
    enrollmentId, user.id, challenge.id, challenge.level_id, challenge.duration_days, weight, nowIso(), nowIso()
  );
  activateEnrollment(enrollmentId, user.id, "client");
  redirect("/plan");
}
