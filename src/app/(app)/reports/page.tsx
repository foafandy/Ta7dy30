import Link from "next/link";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { computeSummary, pct } from "@/lib/adherence";
import { dayIndexOf, getLatestEnrollment } from "@/lib/plans";
import { Bars, Empty, MetricBar, PageHeader, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ReportsPageClient({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { week } = await searchParams;

  const enrollment = getLatestEnrollment(user.id);
  if (!enrollment) {
    return (
      <div>
        <PageHeader eyebrow={t("app.name")} title={t("report.title")} />
        <Empty title={t("report.noResults")} action={t("dash.chooseChallenge")} href="/challenges" />
      </div>
    );
  }

  const summary = computeSummary(enrollment.id);
  const currentDay = Math.max(1, dayIndexOf(enrollment));
  const weekCount = Math.max(1, Math.ceil(Math.max(currentDay, 1) / 7));
  const selectedWeek = Math.min(weekCount, Math.max(1, Number(week) || weekCount));
  const weekStart = (selectedWeek - 1) * 7 + 1;
  const weekEnd = Math.min(enrollment.duration_days, selectedWeek * 7);
  const weekDays = summary.days.filter((day) => day.dayIndex >= weekStart && day.dayIndex <= weekEnd);
  const weekSummary = computeSummary(enrollment.id, { uptoDay: weekEnd });
  const weekAggregate = weekDays.reduce(
    (acc, day) => ({
      workout: { earned: acc.workout.earned + day.workout.earned, available: acc.workout.available + day.workout.available },
      nutrition: { earned: acc.nutrition.earned + day.nutrition.earned, available: acc.nutrition.available + day.nutrition.available },
      tracking: { earned: acc.tracking.earned + day.tracking.earned, available: acc.tracking.available + day.tracking.available },
      approved: acc.approved + day.approved,
      total: acc.total + day.total,
    }),
    {
      workout: { earned: 0, available: 0 },
      nutrition: { earned: 0, available: 0 },
      tracking: { earned: 0, available: 0 },
      approved: 0,
      total: 0,
    }
  );
  const weekScore = weekDays.length
    ? Math.round((weekDays.reduce((sum, day) => sum + day.score, 0) / weekDays.length) * 10) / 10
    : 0;

  const rows = weekDays.length > 0 ? weekDays : summary.days;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={t("app.tagline")}
        title={t("report.title")}
        sub={t("progress.notCriterion")}
        action={
          <Link href="/progress" className="btn-ghost btn-sm">
            {t("nav.progress")}
          </Link>
        }
      />

      <div className="scroll-x flex gap-1.5 overflow-x-auto pb-1">
        {Array.from({ length: weekCount }, (_, index) => index + 1).map((value) => (
          <Link
            key={value}
            href={`/reports?week=${value}`}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              value === selectedWeek ? "border-mint/45 bg-mint/12 text-mint" : "border-line text-muted hover:border-mint/30"
            }`}
          >
            {t("report.week", { n: value })}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("report.week", { n: selectedWeek })} value={`${weekScore}%`} tone={weekScore >= 80 ? "good" : weekScore >= 50 ? "warn" : "bad"} />
        <Stat label={t("report.overall")} value={`${summary.score}%`} tone={summary.score >= 80 ? "good" : "warn"} />
        <Stat label={t("report.approvedOf", { a: weekAggregate.approved, b: weekAggregate.total })} value={weekAggregate.total ? `${Math.round((weekAggregate.approved / weekAggregate.total) * 100)}%` : "—"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card">
          <h2 className="h2">{t("report.summary")}</h2>
          <div className="mt-3 space-y-3">
            <MetricBar label={t("report.workoutAdherence")} value={pct(weekAggregate.workout)} detail={`${Math.round(weekAggregate.workout.earned)}/${Math.round(weekAggregate.workout.available)}`} />
            <MetricBar label={t("report.nutritionAdherence")} value={pct(weekAggregate.nutrition)} detail={`${Math.round(weekAggregate.nutrition.earned)}/${Math.round(weekAggregate.nutrition.available)}`} />
          </div>
          <div className="mt-4 border-t border-line pt-4">
            <p className="text-[11px] font-semibold text-sand">{t("report.monthly")}</p>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold text-[var(--color-sand)] tabular-nums">{summary.score}%</span>
              <span className="text-[11px] text-muted">
                {t("common.dayOf", { n: currentDay, total: enrollment.duration_days })}
              </span>
            </div>
            <div className="mt-2">
              <Bars values={summary.days.map((day) => day.score)} labels={summary.days.map((day) => `${day.dayIndex}`)} />
            </div>
          </div>
        </section>

        <section className="card">
          <h2 className="h2">{t("report.perDay")}</h2>
          <div className="mt-3 max-h-[320px] overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 text-start">{t("common.day")}</th>
                  <th className="py-2 text-start">{t("dash.workoutCompletion")}</th>
                  <th className="py-2 text-start">{t("dash.nutritionCompliance")}</th>
                  <th className="py-2 text-end">{t("common.score")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((day) => (
                  <tr key={day.dayIndex} className="table-row">
                    <td className="py-2 text-muted tabular-nums">D{day.dayIndex}</td>
                    <td className="py-2 tabular-nums text-sand">{day.workout.available ? `${Math.round(day.workout.earned)}/${Math.round(day.workout.available)}` : "—"}</td>
                    <td className="py-2 tabular-nums text-sand">{day.nutrition.available ? `${Math.round(day.nutrition.earned)}/${Math.round(day.nutrition.available)}` : "—"}</td>
                    <td className={`py-2 text-end font-bold tabular-nums ${day.score >= 80 ? "text-mint" : day.score >= 50 ? "text-amber" : "text-danger"}`}>
                      {day.score}%
                    </td>
                  </tr>
                ))}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-muted">
                      {t("common.noData")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-muted">
            {t("report.approvedOf", { a: weekSummary.approved, b: weekSummary.available })}
          </p>
        </section>
      </div>

      <p className="text-[10px] leading-relaxed text-muted">{t("progress.notCriterion")}</p>
    </div>
  );
}
