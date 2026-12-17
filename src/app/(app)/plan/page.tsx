import Link from "next/link";
import { redirect } from "next/navigation";
import { all, get, parseJson } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, statusKey } from "@/lib/i18n";
import {
  dayIndexOf,
  dayTasks,
  getLiveEnrollment,
  mealTargets,
  planForDay,
} from "@/lib/plans";
import { mealItems, workoutExercises } from "@/lib/submissions";
import { logHabitAction } from "@/app/actions/client";
import {
  Field,
  MetricBar,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { IconArrow, IconCheck, IconDumbbell, IconCamera } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; msg?: string; e?: string }>;
}) {
  const user = await requireClient();
  if (!user.assessmentCompletedAt) redirect("/assessment");
  const locale = await getLocale();
  const t = makeT(locale);
  const params = await searchParams;

  const enrollment = getLiveEnrollment(user.id);
  if (!enrollment) redirect("/dashboard");
  if (enrollment.status === "awaiting_payment") redirect("/dashboard");

  const currentDay = Math.max(1, dayIndexOf(enrollment));
  const requested = Number(params.day);
  const day = Number.isFinite(requested) ? Math.min(currentDay, Math.max(1, Math.round(requested))) : currentDay;
  const isToday = day === currentDay;

  const planDay = planForDay(enrollment.id, day);
  if (!planDay) redirect("/dashboard");
  const tasks = dayTasks(enrollment.id, day);

  const workoutTask = tasks.find((task) => task.kind === "workout");
  const mealTasks = tasks.filter((task) => task.kind === "meal");
  const habitTasks = tasks.filter((task) => task.kind === "habit");

  const equipment = get<{ equipment: string | null }>(`SELECT equipment FROM user_profiles WHERE user_id = ?`, user.id)?.equipment;
  const exercises = planDay.workout_day_id ? workoutExercises(planDay.workout_day_id, equipment) : [];
  const meals = mealTasks.map((task) => {
    const meal = task.ref_id
      ? get<{ id: string; slot: string; name_en: string; name_ar: string }>(
          `SELECT id, slot, name_en, name_ar FROM meals WHERE id = ?`,
          task.ref_id
        )
      : undefined;
    const items = task.ref_id ? mealItems(task.ref_id) : [];
    const totals = items.reduce(
      (acc, item) => ({
        kcal: acc.kcal + item.calories,
        p: acc.p + item.protein_g,
        c: acc.c + item.carbs_g,
        f: acc.f + item.fat_g,
      }),
      { kcal: 0, p: 0, c: 0, f: 0 }
    );
    return { task, meal, items, totals };
  });

  const submitted = all<{ task_id: string; declared: string | null }>(
    `SELECT s.task_id, s.declared FROM task_submissions s
       JOIN daily_tasks t ON t.id = s.task_id
      WHERE t.enrollment_id = ? AND t.day_index = ? AND s.status = 'Approved'`,
    enrollment.id,
    day
  );
  const declaredByTask = new Map(
    submitted.map((row) => [row.task_id, parseJson<Record<string, number | string>>(row.declared, {})])
  );

  const waterValue = 3000;
  const activityValue = Number(get<{ value: string }>(`SELECT value FROM settings WHERE key = 'activity_target_min'`)?.value ?? 30);
  const waterTarget = Number(get<{ value: string }>(`SELECT value FROM settings WHERE key = 'water_target_ml'`)?.value ?? 3000);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("plan.day", { n: day })}
        title={t("plan.title")}
        sub={`${planDay.plan_date} · ${t("common.dayOf", { n: day, total: enrollment.duration_days })}`}
        action={
          isToday ? null : (
            <Link href="/plan" className="btn-ghost btn-sm">
              {t("common.today")}
            </Link>
          )
        }
      />

      {params.msg === "habit_saved" ? <Notice tone="good">{t("common.saved")}</Notice> : null}
      {params.e ? (
        <Notice tone="danger">{locale === "ar" ? "تعذّر تسجيل القيمة، تحقق من المدخلات." : "Could not save that value. Please check the input."}</Notice>
      ) : null}

      <div className="scroll-x -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {Array.from({ length: currentDay }, (_, index) => index + 1).map((value) => (
          <Link
            key={value}
            href={`/plan?day=${value}`}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-xs font-bold tabular-nums transition ${
              value === day
                ? "border-mint/50 bg-mint/15 text-mint"
                : value === currentDay
                  ? "border-mint/25 text-mint/80"
                  : "border-line text-muted hover:border-mint/30"
            }`}
          >
            {value}
          </Link>
        ))}
      </div>

      {!isToday ? (
        <Notice tone="info">{t("plan.locked")}</Notice>
      ) : null}
      {planDay.is_rest_day ? (
        <Notice tone="good">{t("plan.restNote")}</Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className="card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="h2">{t("plan.workout")}</h2>
              <p className="mt-1 text-xs text-muted">
                {workoutTask ? pick(locale, workoutTask.title_en, workoutTask.title_ar) : t("plan.rest")}
              </p>
            </div>
            {workoutTask ? <StatusBadge status={workoutTask.status} label={t(statusKey(workoutTask.status))} /> : null}
          </div>

          {workoutTask ? (
            <>
              <ul className="mt-4 divide-y divide-line/70">
                {exercises.map((exercise) => (
                  <li key={exercise.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-sand">
                        {exercise.name_en}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">
                        {exercise.sets} × {exercise.reps} · {exercise.rest_seconds}s {t("workout.rest")}
                      </p>
                    </div>
                    {exercise.video_url ? (
                      <a
                        href={exercise.video_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="chip shrink-0 hover:border-mint/50 hover:text-mint"
                      >
                        {t("workout.watch")}
                      </a>
                    ) : null}
                  </li>
                ))}
                {exercises.length === 0 ? <li className="py-3 text-sm text-muted">{t("common.noData")}</li> : null}
              </ul>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={`/plan/workout/${workoutTask.id}`} className="btn-primary btn-sm">
                  <IconDumbbell width={15} height={15} />
                  {workoutTask.status === "Approved" ? t("common.view") : t("plan.startWorkout")}
                </Link>
              </div>
              {!isToday ? null : workoutTask.status === "Pending" ? (
                <p className="mt-3 text-[11px] leading-relaxed text-muted">{t("workout.proofNote")}</p>
              ) : null}
            </>
          ) : (
            <p className="mt-4 text-sm text-muted">{t("plan.restNote")}</p>
          )}
        </section>

        <section className="hidden" id="habits">
          <h2 className="h2">{t("plan.habits")}</h2>
          <p className="mt-1 text-xs text-muted">{t("report.habitAdherence")} — 20%</p>
          <ul className="mt-4 space-y-3">
            {habitTasks.map((task) => {
              const value = declaredByTask.get(task.id);
              const label = t(`habit.${task.habit_key}`);
              const approved = task.status === "Approved";
              const editable = isToday && !approved;
              return (
                <li key={task.id} className="rounded-xl border border-line bg-ink/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-sand">{label}</p>
                    <StatusBadge status={task.status} label={t(statusKey(task.status))} />
                  </div>
                  {approved && value ? (
                    <p className="mt-1.5 text-[11px] text-mint/80">
                      {task.habit_key === "water"
                        ? `${value.water_ml} ml`
                        : task.habit_key === "activity"
                          ? `${value.activity_min} ${t("common.minutes")}`
                          : task.habit_key === "weight"
                            ? `${value.weight_kg} kg`
                            : String(value.notes ?? "").slice(0, 140)}
                    </p>
                  ) : null}
                  {editable ? (
                    <form action={logHabitAction} className="mt-2 flex items-end gap-2">
                      <input type="hidden" name="taskId" value={task.id} />
                      <input type="hidden" name="habit" value={task.habit_key ?? ""} />
                      <input type="hidden" name="dayIndex" value={day} />
                      {task.habit_key === "notes" ? (
                        <div className="flex-1">
                          <Field label={t("common.notes")}>
                            <input className="input" name="notes" maxLength={1000} required placeholder="…" />
                          </Field>
                        </div>
                      ) : (
                        <div className="flex-1">
                          <Field
                            label={
                              task.habit_key === "water"
                                ? `${t("plan.water")} (ml)`
                                : task.habit_key === "activity"
                                  ? `${t("plan.activity")} (${t("common.minutes")})`
                                  : `${t("plan.weightToday")} (kg)`
                            }
                          >
                            <input
                              className="input"
                              name={task.habit_key === "water" ? "water" : task.habit_key === "activity" ? "activity" : "weight"}
                              type="number"
                              step={task.habit_key === "weight" ? "0.1" : "10"}
                              min={task.habit_key === "weight" ? 30 : 1}
                              max={task.habit_key === "water" ? 8000 : task.habit_key === "activity" ? 600 : 350}
                              defaultValue={
                                task.habit_key === "water"
                                  ? waterTarget
                                  : task.habit_key === "activity"
                                    ? activityValue
                                    : ""
                              }
                              required
                              dir="ltr"
                            />
                          </Field>
                        </div>
                      )}
                      <button type="submit" className="btn-primary btn-sm mb-0.5">
                        {t("common.save")}
                      </button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-[10px] leading-relaxed text-muted">
            {locale === "ar"
              ? `هدف الماء اليومي ${waterTarget} مل، والنشاط ${activityValue} دقيقة.`
              : `Daily water target ${waterTarget} ml, activity ${activityValue} min.`}
          </p>
        </section>
      </div>

      <section className="card">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="h2">{t("plan.nutrition")}</h2>
            <p className="mt-1 text-xs text-muted">
              {t("plan.targetCalories")}: {enrollment.target_calories ?? "—"} {t("common.kcal")} ·{" "}
              {t("plan.protein")} {enrollment.target_protein_g ?? "—"}g · {t("plan.carbs")}{" "}
              {enrollment.target_carbs_g ?? "—"}g · {t("plan.fat")} {enrollment.target_fat_g ?? "—"}g
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {meals.map(({ task, meal, items, totals }) => {
            const target = mealTargets(enrollment, meal?.slot ?? "breakfast");
            const completion = target.calories > 0 ? Math.min(100, (totals.kcal / target.calories) * 100) : 0;
            return (
              <div key={task.id} className="rounded-xl border border-line bg-ink/40 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-sand">
                      {pick(locale, meal?.name_en, meal?.name_ar) ?? pick(locale, task.title_en, task.title_ar)}
                    </p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-wider text-muted">
                      {meal?.slot
                        ? locale === "ar"
                          ? ({ breakfast: "فطور", lunch: "غداء", dinner: "عشاء", snack: "سناك" } as Record<string, string>)[meal.slot]
                          : meal.slot
                        : ""}
                    </p>
                  </div>
                  <StatusBadge status={task.status} label={t(statusKey(task.status))} />
                </div>
                <ul className="mt-2.5 space-y-1 text-[11px] text-muted">
                  {items.slice(0, 4).map((item) => (
                    <li key={item.id} className="flex justify-between gap-2">
                      <span className="truncate">{pick(locale, item.name_en, item.name_ar)}</span>
                      <span className="shrink-0 tabular-nums">{item.grams}g</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                  <span className="tabular-nums">
                    {Math.round(totals.kcal)} / {target.calories} {t("common.kcal")}
                  </span>
                  <span className="tabular-nums">
                    P {Math.round(totals.p)}g · C {Math.round(totals.c)}g · F {Math.round(totals.f)}g
                  </span>
                </div>
                <div className="mt-2">
                  <MetricBar label="" value={completion} />
                </div>
                <Link href={`/plan/meal/${task.id}`} className="btn-ghost btn-sm mt-3 w-full">
                  <IconCamera width={14} height={14} />
                  {task.status === "Approved" ? t("common.view") : t("plan.openMeal")}
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      <div className="hidden">
        <IconCheck />
      </div>
    </div>
  );
}
