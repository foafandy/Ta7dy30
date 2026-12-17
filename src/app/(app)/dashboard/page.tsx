import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey, statusKey } from "@/lib/i18n";
import { computeSummary, pct } from "@/lib/adherence";
import { dayTasks, dayIndexOf, getLatestEnrollment, getLiveEnrollment } from "@/lib/plans";
import { ensureDailyReminders, ensureMilestoneNotifications } from "@/lib/notifications";
import { Bars, MetricBar, Money, Notice, PageHeader, Ring, Stat, StatusBadge } from "@/components/ui";
import { IconArrow, IconCamera, IconCheck, IconDumbbell, IconList } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);

  const enrollment = getLiveEnrollment(user.id);
  const latest = enrollment ?? getLatestEnrollment(user.id);
  const profile = get<{
    full_name: string;
    current_weight_kg: number | null;
    target_weight_kg: number | null;
    assessment_completed_at: string | null;
  }>(`SELECT full_name, current_weight_kg, target_weight_kg, assessment_completed_at FROM user_profiles WHERE user_id = ?`, user.id);

  if (!latest) {
    return (
      <div>
        <PageHeader
          eyebrow={t("app.tagline")}
          title={t("dash.hello", { name: profile?.full_name?.split(" ")[0] || "" })}
          sub={t("dash.noChallengeBody")}
        />
        <div className="card flex flex-col items-start gap-4 py-10">
          <div className="grid h-12 w-12 place-items-center rounded-2xl border border-mint/25 bg-mint/10 text-mint">
            <IconList width={22} height={22} />
          </div>
          <div>
            <p className="font-bold text-[var(--color-sand)]">{t("dash.noChallenge")}</p>
            <p className="mt-1 max-w-lg text-sm text-muted">
              {profile?.assessment_completed_at ? t("dash.noChallengeBody") : t("ob.reviewNote")}
            </p>
          </div>
          <Link
            href={profile?.assessment_completed_at ? "/challenges" : "/assessment"}
            className="btn-primary"
          >
            {profile?.assessment_completed_at ? t("dash.chooseChallenge") : t("ob.title")}
            <IconArrow width={16} height={16} />
          </Link>
        </div>
      </div>
    );
  }

  const challenge = get<{
    title_en: string;
    title_ar: string;
    refund_threshold_pct: number;
    price_cents: number;
    currency: string;
  }>(
    `SELECT title_en, title_ar, refund_threshold_pct, price_cents, currency
       FROM challenges WHERE id = ?`,
    latest.challenge_id
  );
  const level = get<{ name_en: string; name_ar: string }>(
    `SELECT name_en, name_ar FROM fitness_levels WHERE id = ?`,
    latest.level_id
  );
  const threshold = challenge?.refund_threshold_pct ?? 80;

  if (latest.status === "awaiting_payment") {
    const payment = get<{ status: string; amount_cents: number; currency: string }>(
      `SELECT status, amount_cents, currency FROM payments WHERE enrollment_id = ? ORDER BY created_at DESC LIMIT 1`,
      latest.id
    );
    return (
      <div>
        <PageHeader
          eyebrow={t("app.name")}
          title={t("checkout.pending")}
          sub={pick(locale, challenge?.title_en, challenge?.title_ar)}
        />
        <div className="grid gap-4 md:grid-cols-3">
          <Stat
            label={t("refund.amount")}
            value={payment ? <Money cents={payment.amount_cents} currency={payment.currency} /> : "—"}
          />
          <Stat label={t("admin.payments.title")} value={<StatusBadge status={payment?.status ?? "pending"} label={t("common.pending")} />} />
          <Stat label={t("common.level")} value={pick(locale, level?.name_en, level?.name_ar)} />
        </div>
        <div className="mt-4">
          <Notice tone="warn">{t("checkout.pendingBody")}</Notice>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/checkout?enrollment=${latest.id}`} className="btn-ghost btn-sm">
            {t("checkout.title")}
          </Link>
          <Link href="/profile" className="btn-ghost btn-sm">
            {t("nav.profile")}
          </Link>
        </div>
      </div>
    );
  }

  if (latest.status === "completed") {
    return (
      <div>
        <PageHeader
          eyebrow={t("results.title")}
          title={pick(locale, challenge?.title_en, challenge?.title_ar) ?? t("results.title")}
          sub={t("results.sub")}
        />
        <div className="grid gap-4 md:grid-cols-[auto_1fr]">
          <div className="card flex flex-col items-center justify-center gap-2">
            <Ring value={latest.final_score ?? 0} label={t("results.finalScore")} />
            <StatusBadge
              status={latest.refund_state === "not_eligible" ? "Rejected" : "Approved"}
              label={t(refundStateKey(latest.refund_state))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label={t("results.threshold")} value={`${threshold}%`} />
            <Stat
              label={t("common.weight")}
              value={latest.initial_weight_kg ? `${latest.initial_weight_kg} kg` : "—"}
            />
            <Stat label={t("common.score")} value={`${latest.final_score ?? 0}%`} tone={(latest.final_score ?? 0) >= threshold ? "good" : "warn"} />
            <Stat label={t("common.status")} value={<StatusBadge status={latest.refund_state} label={t(refundStateKey(latest.refund_state))} />} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/results" className="btn-primary btn-sm">
            {t("results.title")}
          </Link>
          <Link href="/reports" className="btn-ghost btn-sm">
            {t("report.title")}
          </Link>
          <Link href="/refund" className="btn-ghost btn-sm">
            {t("refund.title")}
          </Link>
        </div>
      </div>
    );
  }

  const currentDay = Math.max(1, dayIndexOf(latest));
  const summary = computeSummary(latest.id, { uptoDay: currentDay });
  const tasks = dayTasks(latest.id, currentDay).filter((task) => task.kind !== "habit");
  const pendingReviews = get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM daily_tasks WHERE enrollment_id = ? AND status = 'Under Review'`,
    latest.id
  )?.n ?? 0;
  const weightRecord = get<{ weight_kg: number | null }>(
    `SELECT weight_kg FROM progress_records WHERE enrollment_id = ? AND weight_kg IS NOT NULL
      ORDER BY recorded_on DESC LIMIT 1`,
    latest.id
  );
  const currentWeight = weightRecord?.weight_kg ?? latest.initial_weight_kg;
  const weightChange =
    currentWeight != null && latest.initial_weight_kg != null
      ? Math.round((currentWeight - latest.initial_weight_kg) * 10) / 10
      : null;
  const remaining = Math.max(0, latest.duration_days - currentDay);
  let streak = 0;
  for (let i = summary.days.length - 1; i >= 0; i--) {
    const day = summary.days[i];
    if (day.total > 0 && day.approved === day.total) streak += 1;
    else break;
  }
  ensureDailyReminders(user.id, latest.id, currentDay);
  ensureMilestoneNotifications(user.id, latest.id, currentDay, summary.score);

  const weekDays = summary.days.slice(-7);
  const greetingName = profile?.full_name?.split(" ")[0] || t("common.dashboard");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${pick(locale, level?.name_en, level?.name_ar)} · ${t("common.dayOf", { n: currentDay, total: latest.duration_days })}`}
        title={t("dash.hello", { name: greetingName })}
        sub={pick(locale, challenge?.title_en, challenge?.title_ar)}
        action={
          <Link href="/plan" className="btn-primary btn-sm">
            {t("dash.openPlan")}
            <IconArrow width={15} height={15} />
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="card relative overflow-hidden">
          <div className="absolute -end-16 -top-16 h-48 w-48 rounded-full bg-mint/10 blur-3xl" />
          <div className="flex flex-wrap items-center gap-6">
            <Ring value={summary.score} label={t("dash.commitment")} size={150} />
            <div className="min-w-[180px] flex-1 space-y-3.5">
              <MetricBar
                label={t("dash.workoutCompletion")}
                value={pct(summary.workout)}
                detail={`${Math.round(summary.workout.earned)}/${Math.round(summary.workout.available)}`}
              />
              <MetricBar
                label={t("dash.nutritionCompliance")}
                value={pct(summary.nutrition)}
                detail={`${Math.round(summary.nutrition.earned)}/${Math.round(summary.nutrition.available)}`}
              />
            </div>
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-muted">{t("dash.scoreExplain")}</p>
          {pendingReviews > 0 ? (
            <p className="mt-2 text-[11px] font-medium text-amber">
              {t("dash.pendingReviews", { n: pendingReviews })}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Stat label={t("dash.daysCompleted")} value={currentDay - 1} sub={t("common.dayOf", { n: currentDay, total: latest.duration_days })} />
          <Stat label={t("dash.daysRemaining")} value={remaining} sub={t("common.days", { n: remaining })} />
          <Stat
            label={t("dash.weight")}
            value={currentWeight != null ? `${currentWeight} kg` : "—"}
            sub={
              weightChange != null
                ? `${weightChange > 0 ? "+" : ""}${weightChange} kg`
                : t("common.optional")
            }
          />
          <Stat
            label={t("dash.streak")}
            value={streak}
            tone={streak > 0 ? "good" : "default"}
            sub={t("common.days", { n: streak })}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className="card">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="h2">{t("dash.dailyPlan")}</h2>
              <p className="mt-1 text-xs text-muted">{t("plan.day", { n: currentDay })}</p>
            </div>
            <Link href="/plan" className="btn-ghost btn-sm">
              {t("common.view")}
            </Link>
          </div>
          <ul className="space-y-2">
            {tasks.length === 0 ? <li className="text-sm text-muted">{t("common.noData")}</li> : null}
            {tasks.map((task) => {
              const href =
                task.kind === "workout"
                  ? `/plan/workout/${task.id}`
                  : task.kind === "meal"
                    ? `/plan/meal/${task.id}`
                    : `/plan#habits`;
              return (
                <li key={task.id}>
                  <Link
                    href={href}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition ${
                      task.status === "Approved"
                        ? "border-mint/20 bg-mint/[0.05]"
                        : "border-line bg-ink/40 hover:border-mint/35"
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border ${
                        task.status === "Approved"
                          ? "border-mint/30 bg-mint/15 text-mint"
                          : "border-line text-muted"
                      }`}
                    >
                      {task.status === "Approved" ? (
                        <IconCheck width={16} height={16} />
                      ) : task.kind === "workout" ? (
                        <IconDumbbell width={16} height={16} />
                      ) : task.kind === "meal" ? (
                        <IconCamera width={16} height={16} />
                      ) : (
                        <IconList width={16} height={16} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-sand">
                        {pick(locale, task.title_en, task.title_ar)}
                      </span>
                      <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-muted">
                        {task.kind === "workout"
                          ? t("plan.workout")
                          : task.kind === "meal"
                            ? t("plan.nutrition")
                            : t(`habit.${task.habit_key}`)}
                      </span>
                    </span>
                    <StatusBadge status={task.status} label={t(statusKey(task.status))} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="space-y-4">
          <section className="card">
            <h2 className="h2">{t("dash.weekly")}</h2>
            <p className="mt-1 text-xs text-muted">{t("report.perDay")}</p>
            <div className="mt-4">
              <Bars values={weekDays.map((d) => d.score)} labels={weekDays.map((d) => `D${d.dayIndex}`)} />
            </div>
          </section>

          <section className="card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="h2">{locale === "ar" ? "تقدم التحدي" : "Challenge progress"}</h2>
              </div>
            </div>
            <div className="mt-3">
              <MetricBar
                label={t("common.score")}
                value={summary.score}
                detail={`${summary.score}%`}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
