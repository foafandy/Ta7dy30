import "server-only";
import { all, get, nowIso, run, uid } from "./db";

export type ScoreWeights = { workout: number; nutrition: number; tracking: number };

export type GroupStats = { earned: number; available: number };
export type DayScore = {
  dayIndex: number;
  date: string;
  score: number;
  workout: GroupStats;
  nutrition: GroupStats;
  tracking: GroupStats;
  approved: number;
  total: number;
  hasPlan: boolean;
};

export type ScoreSummary = {
  score: number;
  workout: GroupStats;
  nutrition: GroupStats;
  tracking: GroupStats;
  approved: number;
  available: number;
  days: DayScore[];
  weights: ScoreWeights;
};

type TaskRow = {
  kind: "workout" | "meal" | "habit";
  status: string;
  task_date: string;
  day_index: number;
  points_max: number;
};

export function getWeights(): ScoreWeights {
  const row = get<{
    workout_weight: number;
    nutrition_weight: number;
    tracking_weight: number;
  }>(`SELECT workout_weight, nutrition_weight, tracking_weight FROM adherence_config WHERE id = 1`);
  return {
    workout: row?.workout_weight ?? 40,
    nutrition: row?.nutrition_weight ?? 40,
    tracking: 0,
  };
}

export function getConfig() {
  const row = get<{
    workout_weight: number;
    nutrition_weight: number;
    tracking_weight: number;
    auto_approve_nutrition: number;
    min_confidence: number;
    weight_check_interval: number;
  }>(`SELECT * FROM adherence_config WHERE id = 1`);
  return {
    workoutWeight: row?.workout_weight ?? 40,
    nutritionWeight: row?.nutrition_weight ?? 40,
    trackingWeight: 0,
    autoApproveNutrition: row?.auto_approve_nutrition ?? 85,
    minConfidence: row?.min_confidence ?? 60,
    weightCheckInterval: Math.max(1, row?.weight_check_interval ?? 7),
  };
}

function ratio(g: GroupStats) {
  return g.available > 0 ? g.earned / g.available : 0;
}

export function weightedScore(
  workout: GroupStats,
  nutrition: GroupStats,
  _tracking: GroupStats,
  weights: ScoreWeights = getWeights()
) {
  const groups: Array<[GroupStats, number]> = [
    [workout, weights.workout],
    [nutrition, weights.nutrition],
  ];
  const active = groups.filter(([g, w]) => g.available > 0 && w > 0);
  if (active.length === 0) return 0;
  const weightSum = active.reduce((sum, [, w]) => sum + w, 0);
  const numerator = active.reduce((sum, [g, w]) => sum + ratio(g) * w, 0);
  return Math.round((numerator / weightSum) * 1000) / 10;
}

export function computeSummary(
  enrollmentId: string,
  options: { uptoDay?: number; weights?: ScoreWeights } = {}
): ScoreSummary {
  const weights = options.weights ?? getWeights();
  const rows = all<TaskRow>(
    `SELECT kind, status, task_date, day_index, points_max
       FROM daily_tasks WHERE enrollment_id = ? ORDER BY day_index`,
    enrollmentId
  );
  const byDay = new Map<number, DayScore>();
  for (const row of rows) {
    if (options.uptoDay !== undefined && row.day_index > options.uptoDay) continue;
    let day = byDay.get(row.day_index);
    if (!day) {
      day = {
        dayIndex: row.day_index,
        date: row.task_date,
        score: 0,
        workout: { earned: 0, available: 0 },
        nutrition: { earned: 0, available: 0 },
        tracking: { earned: 0, available: 0 },
        approved: 0,
        total: 0,
        hasPlan: true,
      };
      byDay.set(row.day_index, day);
    }
    if (row.kind === "habit") continue;
    const group = row.kind === "workout" ? day.workout : day.nutrition;
    group.available += row.points_max;
    if (row.status === "Approved") {
      group.earned += row.points_max;
      day.approved += 1;
    }
    day.total += 1;
  }

  const days = [...byDay.values()].sort((a, b) => a.dayIndex - b.dayIndex);
  const total: ScoreSummary = {
    score: 0,
    workout: { earned: 0, available: 0 },
    nutrition: { earned: 0, available: 0 },
    tracking: { earned: 0, available: 0 },
    approved: 0,
    available: 0,
    days,
    weights,
  };
  for (const day of days) {
    day.score = weightedScore(day.workout, day.nutrition, day.tracking, weights);
    total.workout.earned += day.workout.earned;
    total.workout.available += day.workout.available;
    total.nutrition.earned += day.nutrition.earned;
    total.nutrition.available += day.nutrition.available;
    total.approved += day.approved;
    total.available += day.total;
  }
  total.score = weightedScore(total.workout, total.nutrition, total.tracking, weights);
  return total;
}

export const pct = (g: GroupStats) =>
  g.available > 0 ? Math.round((g.earned / g.available) * 100) : 0;

/** Persist the auditable per-day record. */
export function refreshDayRecord(enrollmentId: string, dayIndex: number) {
  const summary = computeSummary(enrollmentId, { uptoDay: dayIndex });
  const day = summary.days.find((d) => d.dayIndex === dayIndex);
  if (!day) return;
  run(
    `INSERT INTO adherence_records
       (id, enrollment_id, day_index, record_date, workout_earned, workout_available,
        nutrition_earned, nutrition_available, tracking_earned, tracking_available,
        score, computed_at, locked)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0)
     ON CONFLICT(enrollment_id, day_index) DO UPDATE SET
       workout_earned = excluded.workout_earned,
       workout_available = excluded.workout_available,
       nutrition_earned = excluded.nutrition_earned,
       nutrition_available = excluded.nutrition_available,
       tracking_earned = excluded.tracking_earned,
       tracking_available = excluded.tracking_available,
       score = excluded.score,
       computed_at = excluded.computed_at`,
    uid("adh"),
    enrollmentId,
    dayIndex,
    day.date,
    day.workout.earned,
    day.workout.available,
    day.nutrition.earned,
    day.nutrition.available,
    day.tracking.earned,
    day.tracking.available,
    day.score,
    nowIso()
  );
}

export function refreshEnrollment(enrollmentId: string) {
  const days = all<{ day_index: number }>(
    `SELECT DISTINCT day_index FROM daily_tasks WHERE enrollment_id = ?`,
    enrollmentId
  );
  for (const d of days) refreshDayRecord(enrollmentId, d.day_index);
}

/** Apply administrative point adjustments to an aggregate score. */
export function applyAdjustments(enrollmentId: string, score: number) {
  const row = get<{ delta: number }>(
    `SELECT COALESCE(SUM(points_delta), 0) AS delta FROM score_adjustments WHERE enrollment_id = ?`,
    enrollmentId
  );
  const adjusted = score + (row?.delta ?? 0);
  return Math.max(0, Math.min(100, Math.round(adjusted * 10) / 10));
}
