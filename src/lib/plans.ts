import "server-only";
import { all, get, nowIso, run, tx, uid } from "./db";
import { getConfig } from "./adherence";
import { notify } from "./notifications";
import { audit } from "./db";

export type Profile = {
  user_id: string;
  full_name: string;
  age: number | null;
  gender: string | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  target_weight_kg: number | null;
  fitness_goal: string | null;
  experience: string | null;
  activity_level: string | null;
  training_days: string | null;
};

const ACTIVITY_MULT: Record<string, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
  very_high: 1.9,
};

/**
 * Mifflin-St Jeor BMR, activity factor, goal adjustment, protein per kg of
 * body weight. Deterministic and stored on the enrollment.
 */
export function macroTargets(profile: {
  gender: string | null;
  age: number | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  activity_level: string | null;
  fitness_goal: string | null;
}) {
  const weight = profile.current_weight_kg ?? 75;
  const height = profile.height_cm ?? 172;
  const age = profile.age ?? 30;
  const male = profile.gender !== "female";
  const bmr = 10 * weight + 6.25 * height - 5 * age + (male ? 5 : -161);
  const mult = ACTIVITY_MULT[profile.activity_level ?? "light"] ?? 1.375;
  let calories = bmr * mult;
  switch (profile.fitness_goal) {
    case "fat_loss":
      calories -= 400;
      break;
    case "muscle_gain":
      calories += 300;
      break;
    case "recomposition":
      calories -= 100;
      break;
    default:
      break;
  }
  calories = Math.max(1300, Math.round(calories / 10) * 10);
  const proteinPerKg = profile.fitness_goal === "muscle_gain" ? 2.0 : 1.8;
  const protein = Math.round(Math.min(weight * proteinPerKg, calories * 0.4) / 5) * 5;
  const fat = Math.round((calories * 0.27) / 9);
  const carbs = Math.max(60, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { calories, protein, carbs, fat };
}

export function recommendLevel(profile: {
  experience?: string | null;
  fitness_goal?: string | null;
}): "L1" | "L2" | "L3" {
  const exp = profile.experience ?? "beginner";
  if (exp === "advanced") return "L3";
  if (exp === "intermediate") return "L2";
  return "L1";
}

export function startDate(today = new Date()) {
  const d = new Date(today);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function addDays(dateIso: string, days: number) {
  const d = new Date(`${dateIso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

export function todayIso() {
  return isoDate(startDate());
}

export function dayIndexOf(enrollment: {
  status: string;
  started_at: string | null;
  duration_days: number;
}): number {
  if (!enrollment.started_at) return 0;
  const start = new Date(`${enrollment.started_at}T00:00:00.000Z`).getTime();
  const today = new Date(`${todayIso()}T00:00:00.000Z`).getTime();
  const diff = Math.floor((today - start) / 864e5) + 1;
  return Math.max(0, Math.min(enrollment.duration_days, diff));
}

export type Enrollment = {
  id: string;
  user_id: string;
  challenge_id: string;
  level_id: string;
  status: "awaiting_payment" | "active" | "completed" | "cancelled";
  duration_days: number;
  started_at: string | null;
  ends_at: string | null;
  initial_weight_kg: number | null;
  target_calories: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  final_score: number | null;
  refund_state: string;
  closed_at: string | null;
  created_at: string;
};

export function getLiveEnrollment(userId: string) {
  return get<Enrollment>(
    `SELECT * FROM challenge_enrollments
      WHERE user_id = ? AND status IN ('awaiting_payment', 'active')
      ORDER BY created_at DESC LIMIT 1`,
    userId
  );
}

export function getLatestEnrollment(userId: string) {
  return get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    userId
  );
}

function mealSlotsFor(dayIndex: number) {
  return dayIndex % 2 === 0 ? "even" : "odd";
}

/**
 * Builds the personalized 30-day plan and its daily tasks inside a transaction.
 * Every task carries snapshot titles so later program edits cannot rewrite a
 * user's history.
 */
export function buildPlan(enrollmentId: string) {
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment) throw new Error("Enrollment not found");
  if (!enrollment.started_at) throw new Error("Enrollment has not started");

  const level = get<{ id: string }>(`SELECT id FROM fitness_levels WHERE id = ?`, enrollment.level_id);
  const workoutProgram = get<{ id: string }>(
    `SELECT id FROM workout_programs WHERE level_id = ? ORDER BY created_at LIMIT 1`,
    enrollment.level_id
  );
  const nutritionProgram = get<{ id: string }>(
    `SELECT id FROM nutrition_programs WHERE level_id = ? ORDER BY created_at LIMIT 1`,
    enrollment.level_id
  );
  if (!level || !workoutProgram || !nutritionProgram) {
    throw new Error("Level program is incomplete");
  }

  run(`DELETE FROM plan_days WHERE enrollment_id = ?`, enrollmentId);
  const config = getConfig();

  const insertDay = `INSERT INTO plan_days
      (id, enrollment_id, day_index, plan_date, workout_day_id, nutrition_day_id, is_rest_day)
      VALUES (?,?,?,?,?,?,?)`;
  const insertTask = `INSERT INTO daily_tasks
      (id, enrollment_id, plan_day_id, day_index, task_date, kind, habit_key, slot, ref_id,
       title_en, title_ar, status, points_max, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'Pending',1,?,?)`;

  tx(() => {
    for (let day = 1; day <= enrollment.duration_days; day++) {
      const planDate = addDays(enrollment.started_at!, day - 1);
      const workoutDay = get<{
        id: string;
        is_rest_day: number;
        title_en: string;
        title_ar: string;
      }>(
        `SELECT id, is_rest_day, title_en, title_ar FROM workout_days
          WHERE program_id = ? AND day_number = ?`,
        workoutProgram.id,
        day
      );
      const nutritionDay = get<{ id: string; title_en: string; title_ar: string }>(
        `SELECT id, title_en, title_ar FROM nutrition_days WHERE program_id = ? AND day_number = ?`,
        nutritionProgram.id,
        day
      );
      const planDayId = uid("pday");
      run(
        insertDay,
        planDayId,
        enrollmentId,
        day,
        planDate,
        workoutDay?.id ?? null,
        nutritionDay?.id ?? null,
        workoutDay?.is_rest_day ? 1 : 0
      );
      const now = nowIso();

      if (workoutDay && !workoutDay.is_rest_day) {
        run(
          insertTask,
          uid("task"),
          enrollmentId,
          planDayId,
          day,
          planDate,
          "workout",
          null,
          "workout",
          workoutDay.id,
          workoutDay.title_en,
          workoutDay.title_ar,
          now,
          now
        );
      }

      if (nutritionDay) {
        const meals = all<{ id: string; slot: string; name_en: string; name_ar: string }>(
          `SELECT id, slot, name_en, name_ar FROM meals WHERE nutrition_day_id = ? ORDER BY sort_order`,
          nutritionDay.id
        );
        for (const meal of meals) {
          run(
            insertTask,
            uid("task"),
            enrollmentId,
            planDayId,
            day,
            planDate,
            "meal",
            null,
            meal.id,
            meal.id,
            meal.name_en,
            meal.name_ar,
            now,
            now
          );
        }
      }

    }
  });
}

export function activateEnrollment(enrollmentId: string, actorId: string, actorRole: string) {
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment || enrollment.status === "active") return;
  const profile = get<Profile>(`SELECT * FROM user_profiles WHERE user_id = ?`, enrollment.user_id);
  const start = todayIso();
  const end = addDays(start, enrollment.duration_days - 1);
  const macros = macroTargets({
    gender: profile?.gender ?? null,
    age: profile?.age ?? null,
    height_cm: profile?.height_cm ?? null,
    current_weight_kg: profile?.current_weight_kg ?? null,
    activity_level: profile?.activity_level ?? null,
    fitness_goal: profile?.fitness_goal ?? null,
  });

  run(
    `UPDATE challenge_enrollments SET status = 'active', started_at = ?, ends_at = ?,
       initial_weight_kg = ?, target_calories = ?, target_protein_g = ?, target_carbs_g = ?,
       target_fat_g = ?, updated_at = ? WHERE id = ?`,
    start,
    end,
    profile?.current_weight_kg ?? null,
    macros.calories,
    macros.protein,
    macros.carbs,
    macros.fat,
    nowIso(),
    enrollmentId
  );
  buildPlan(enrollmentId);
  audit({
    actorId,
    actorRole,
    action: "enrollment.activated",
    entity: "challenge_enrollments",
    entityId: enrollmentId,
    meta: { start, end, macros },
  });
  notify(enrollment.user_id, {
    type: "challenge_started",
    en: { title: "Your challenge has started", body: `Day 1 of ${enrollment.duration_days}. Open today's plan.` },
    ar: { title: "بدأ تحديك", body: `اليوم الأول من ${enrollment.duration_days}. افتح خطة اليوم.` },
    link: "/plan",
    dedupeKey: `started:${enrollmentId}`,
  });
}

/** Per-meal personalized targets derived from the enrollment's daily targets. */
export function mealTargets(enrollment: Enrollment, slot: string) {
  const share: Record<string, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 };
  const s = share[slot] ?? 0.25;
  return {
    calories: Math.round((enrollment.target_calories ?? 2000) * s),
    protein: Math.round((enrollment.target_protein_g ?? 150) * s),
    carbs: Math.round((enrollment.target_carbs_g ?? 200) * s),
    fat: Math.round((enrollment.target_fat_g ?? 65) * s),
  };
}

export function planForDay(enrollmentId: string, dayIndex: number) {
  return get<{
    id: string;
    day_index: number;
    plan_date: string;
    workout_day_id: string | null;
    nutrition_day_id: string | null;
    is_rest_day: number;
  }>(`SELECT * FROM plan_days WHERE enrollment_id = ? AND day_index = ?`, enrollmentId, dayIndex);
}

export function dayTasks(enrollmentId: string, dayIndex: number) {
  return all<{
    id: string;
    kind: "workout" | "meal" | "habit";
    habit_key: string | null;
    slot: string | null;
    ref_id: string | null;
    title_en: string;
    title_ar: string;
    status: string;
    task_date: string;
  }>(
    `SELECT id, kind, habit_key, slot, ref_id, title_en, title_ar, status, task_date
       FROM daily_tasks WHERE enrollment_id = ? AND day_index = ?
      ORDER BY CASE kind WHEN 'workout' THEN 0 WHEN 'meal' THEN 1 ELSE 2 END,
               COALESCE(slot, '')`,
    enrollmentId,
    dayIndex
  );
}

export function taskWithContext(taskId: string) {
  return get<{
    id: string;
    enrollment_id: string;
    day_index: number;
    task_date: string;
    kind: "workout" | "meal" | "habit";
    habit_key: string | null;
    slot: string | null;
    ref_id: string | null;
    title_en: string;
    title_ar: string;
    status: string;
    review_note: string | null;
  }>(
    `SELECT id, enrollment_id, day_index, task_date, kind, habit_key, slot, ref_id,
            title_en, title_ar, status, review_note
       FROM daily_tasks WHERE id = ?`,
    taskId
  );
}

export const mealSlotForDay = mealSlotsFor;
