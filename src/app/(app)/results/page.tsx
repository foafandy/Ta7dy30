import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { computeSummary, pct } from "@/lib/adherence";
import { getLatestEnrollment } from "@/lib/plans";
import { Empty, MetricBar, Notice, PageHeader, Ring, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);

  const enrollment = getLatestEnrollment(user.id);
  if (!enrollment) {
    return (
      <div>
        <PageHeader eyebrow={t("app.name")} title={t("results.title")} />
        <Empty title={t("dash.noChallenge")} action={t("dash.chooseChallenge")} href="/challenges" />
      </div>
    );
  }

  const challenge = get<{ title_en: string; title_ar: string }>(
    `SELECT title_en, title_ar FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  const summary = computeSummary(enrollment.id);
  const finalScore = enrollment.final_score ?? summary.score;
  const closed = enrollment.status === "completed";
  const weightRows = all<{ weight_kg: number | null; recorded_on: string }>(
    `SELECT weight_kg, recorded_on FROM progress_records WHERE enrollment_id = ? AND weight_kg IS NOT NULL
      ORDER BY recorded_on ASC`,
    enrollment.id
  );
  const startWeight = enrollment.initial_weight_kg ?? weightRows[0]?.weight_kg ?? null;
  const endWeight = weightRows[weightRows.length - 1]?.weight_kg ?? startWeight;
  const change = startWeight != null && endWeight != null ? Math.round((endWeight - startWeight) * 10) / 10 : null;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={pick(locale, challenge?.title_en, challenge?.title_ar)}
        title={t("results.title")}
        sub={t("results.sub")}
      />

      {!closed ? (
        <Notice tone="warn">
          {locale === "ar"
            ? "لا تُغلق النتيجة النهائية قبل انتهاء الأيام الثلاثين. هذه معاينة محسوبة من المهام المعتمدة حتى اليوم."
            : "The final result is locked until day 30 closes. This is a live preview from approved tasks."}
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <section className="card flex flex-col items-center justify-center gap-3 py-8">
          <Ring value={finalScore} size={170} label={t("results.finalScore")} />
          <p className="text-xs font-semibold text-mint">{locale === "ar" ? "تقدم التحدي" : "Challenge progress"}</p>
        </section>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label={t("report.workoutAdherence")} value={`${pct(summary.workout)}%`} sub={t("report.approvedOf", { a: Math.round(summary.workout.earned), b: Math.round(summary.workout.available) })} />
          <Stat label={t("report.nutritionAdherence")} value={`${pct(summary.nutrition)}%`} sub={t("report.approvedOf", { a: Math.round(summary.nutrition.earned), b: Math.round(summary.nutrition.available) })} />
          <Stat label={t("progress.starting")} value={startWeight != null ? `${startWeight} kg` : "—"} />
          <Stat label={t("progress.current")} value={endWeight != null ? `${endWeight} kg` : "—"} />
          <Stat label={t("progress.change")} value={change != null ? `${change > 0 ? "+" : ""}${change} kg` : "—"} tone="default" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("results.thirtyDays")}</h2>
          <div className="mt-3 space-y-3">
            <MetricBar label={t("report.workoutAdherence")} value={pct(summary.workout)} />
            <MetricBar label={t("report.nutritionAdherence")} value={pct(summary.nutrition)} />
          </div>
          <p className="mt-3 text-[11px] text-muted">
            {t("results.tasks")}: {summary.approved} / {summary.available}
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">{t("results.weights")}</p>
        </section>

        <section className="card">
          <h2 className="h2">{locale === "ar" ? "ملخص إنجازك" : "Your challenge summary"}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/reports" className="btn-ghost btn-sm">
              {t("report.title")}
            </Link>
            <Link href="/progress" className="btn-ghost btn-sm">
              {t("progress.beforeAfter")}
            </Link>
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-muted">{t("welcome.refund.body")}</p>
        </section>
      </div>
    </div>
  );
}
