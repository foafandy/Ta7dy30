import "server-only";
import { all, get, nowIso, run, uid } from "./db";

export function notify(
  userId: string,
  input: {
    type: string;
    en: { title: string; body?: string };
    ar: { title: string; body?: string };
    link?: string;
    dedupeKey?: string;
  }
) {
  run(
    `INSERT OR IGNORE INTO notifications
       (id, user_id, type, title_en, title_ar, body_en, body_ar, link, dedupe_key, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    uid("ntf"),
    userId,
    input.type,
    input.en.title,
    input.ar.title,
    input.en.body ?? null,
    input.ar.body ?? null,
    input.link ?? null,
    input.dedupeKey ?? null,
    nowIso()
  );
}

export function unreadCount(userId: string) {
  const row = get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL`,
    userId
  );
  return row?.n ?? 0;
}

export function listNotifications(userId: string, limit = 50) {
  return all<{
    id: string;
    type: string;
    title_en: string;
    title_ar: string;
    body_en: string | null;
    body_ar: string | null;
    link: string | null;
    read_at: string | null;
    created_at: string;
  }>(
    `SELECT id, type, title_en, title_ar, body_en, body_ar, link, read_at, created_at
       FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    userId,
    limit
  );
}

/**
 * Lazily generates the daily reminder set for an active enrollment. Deterministic
 * dedupe keys keep this idempotent across page loads.
 */
export function ensureDailyReminders(userId: string, enrollmentId: string, dayIndex: number) {
  if (dayIndex < 1) return;
  const tasks = all<{ kind: string; status: string; title_en: string; title_ar: string }>(
    `SELECT kind, status, title_en, title_ar FROM daily_tasks
      WHERE enrollment_id = ? AND day_index = ?`,
    enrollmentId,
    dayIndex
  );
  if (tasks.length === 0) return;
  const pending = tasks.filter((t) => t.status === "Pending");
  const workoutPending = pending.some((t) => t.kind === "workout");

  if (workoutPending) {
    notify(userId, {
      type: "workout_reminder",
      en: { title: "Workout still pending", body: "Complete today's workout to keep your score on track." },
      ar: { title: "التمرين لم يُسجل بعد", body: "أكمل تمرين اليوم للحفاظ على تقدمك." },
      link: "/plan",
      dedupeKey: `workout:${enrollmentId}:${dayIndex}`,
    });
  }
}

export function ensureMilestoneNotifications(
  userId: string,
  enrollmentId: string,
  dayIndex: number,
  score: number
) {
  if (dayIndex >= 7 && dayIndex % 7 === 0) {
    notify(userId, {
      type: "weekly_report",
      en: {
        title: `Week ${dayIndex / 7} report ready`,
        body: `Your commitment score is ${score}%. Open reports for the full breakdown.`,
      },
      ar: {
        title: `تقرير الأسبوع ${dayIndex / 7} جاهز`,
        body: `درجة التزامك ${score}%. افتح التقارير للتفصيل الكامل.`,
      },
      link: "/reports",
      dedupeKey: `weekly:${enrollmentId}:${dayIndex / 7}`,
    });
  }
  if (dayIndex >= 3 && score > 0 && score < 50) {
    notify(userId, {
      type: "low_adherence",
      en: {
        title: "Your commitment score is dropping",
        body: `You are at ${score}%. Complete today's tasks to keep improving.`,
      },
      ar: {
        title: "درجة التزامك منخفضة",
        body: `أنت عند ${score}%. أكمل مهام اليوم لتحسين النتيجة.`,
      },
      link: "/plan",
      dedupeKey: `low:${enrollmentId}:${dayIndex}`,
    });
  }
}

export function markAllRead(userId: string) {
  run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, nowIso(), userId);
}

export function markRead(userId: string, id: string) {
  run(
    `UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?`,
    nowIso(),
    id,
    userId
  );
}
