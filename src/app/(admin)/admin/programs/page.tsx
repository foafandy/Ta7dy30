import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { getConfig } from "@/lib/adherence";
import { updateChallengeAction, updateLevelAction, updateWeightsAction } from "@/app/actions/admin";
import { Field, Money, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminProgramsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const levels = all<{
    id: string;
    code: string;
    name_en: string;
    name_ar: string;
    description_en: string | null;
    description_ar: string | null;
    weekly_training_days: number;
    workout_program_id: string | null;
    nutrition_program_id: string | null;
  }>(
    `SELECT l.*, 
       (SELECT id FROM workout_programs WHERE level_id = l.id ORDER BY created_at LIMIT 1) AS workout_program_id,
       (SELECT id FROM nutrition_programs WHERE level_id = l.id ORDER BY created_at LIMIT 1) AS nutrition_program_id
      FROM fitness_levels l ORDER BY l.sort_order`
  );
  const challenges = all<{
    id: string;
    level_id: string;
    title_en: string;
    title_ar: string;
    price_cents: number;
    currency: string;
    refund_threshold_pct: number;
    duration_days: number;
    status: string;
  }>(`SELECT * FROM challenges ORDER BY created_at`);
  const weights = getConfig();
  const weightSum = weights.workoutWeight + weights.nutritionWeight + weights.trackingWeight;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow={t("admin.badge")} title={t("admin.programs.title")} sub={t("admin.programs.outsideLevel")} />
      {msg ? <Notice tone="good">{t("admin.programs.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{e === "weights" ? t("admin.settings.weightsNote") : t("common.error")}</Notice> : null}

      <section className="card">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="h2">{t("admin.programs.weights")}</h2>
            <p className="mt-1 text-xs text-muted">{t("admin.settings.weightsNote")}</p>
          </div>
          <span className={`chip ${Math.abs(weightSum - 100) < 0.2 ? "text-mint" : "text-danger"}`}>
            Σ {weightSum}%
          </span>
        </div>
        <form action={updateWeightsAction} className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <input type="hidden" name="back" value="/admin/programs" />
          <input type="hidden" name="autoApprove" value={weights.autoApproveNutrition} />
          <input type="hidden" name="minConfidence" value={weights.minConfidence} />
          <input type="hidden" name="interval" value={weights.weightCheckInterval} />
          <Field label={t("dash.workoutCompletion")}>
            <input className="input" name="workout" type="number" step="1" min={0} max={100} defaultValue={weights.workoutWeight} dir="ltr" />
          </Field>
          <Field label={t("dash.nutritionCompliance")}>
            <input className="input" name="nutrition" type="number" step="1" min={0} max={100} defaultValue={weights.nutritionWeight} dir="ltr" />
          </Field>
          <Field label={t("report.habitAdherence")}>
            <input className="input" name="tracking" type="number" step="1" min={0} max={100} defaultValue={weights.trackingWeight} dir="ltr" />
          </Field>
          <div className="flex items-end">
            <button type="submit" className="btn-primary btn-sm w-full">
              {t("common.save")}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="h2">{t("admin.programs.levels")}</h2>
        {levels.map((level) => {
          const challenge = challenges.find((row) => row.level_id === level.id);
          return (
            <details key={level.id} className="card group" open={false}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-mint/80">{level.code}</p>
                  <p className="mt-1 truncate font-bold text-[var(--color-sand)]">
                    {pick(locale, level.name_en, level.name_ar)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted">
                  <span className="chip">{t("challenges.perWeek", { n: level.weekly_training_days })}</span>
                  <span className="transition group-open:rotate-180">▾</span>
                </div>
              </summary>

              <div className="mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
                <form action={updateLevelAction} className="space-y-2.5">
                  <input type="hidden" name="levelId" value={level.id} />
                  <input type="hidden" name="back" value="/admin/programs" />
                  <p className="text-xs font-semibold text-sand">{t("admin.programs.levels")}</p>
                  <Field label={t("admin.programs.nameEn")}>
                    <input className="input" name="nameEn" defaultValue={level.name_en} required dir="ltr" />
                  </Field>
                  <Field label={t("admin.programs.nameAr")}>
                    <input className="input" name="nameAr" defaultValue={level.name_ar} required dir="rtl" />
                  </Field>
                  <Field label={locale === "ar" ? "الوصف (إنجليزي)" : "Description (English)"}>
                    <textarea className="input min-h-16" name="descEn" defaultValue={level.description_en ?? ""} dir="ltr" />
                  </Field>
                  <Field label={locale === "ar" ? "الوصف (عربي)" : "Description (Arabic)"}>
                    <textarea className="input min-h-16" name="descAr" defaultValue={level.description_ar ?? ""} dir="rtl" />
                  </Field>
                  <Field label={t("admin.programs.weeklyDays")}>
                    <input className="input" name="weekly" type="number" min={1} max={7} defaultValue={level.weekly_training_days} dir="ltr" />
                  </Field>
                  <button type="submit" className="btn-primary btn-sm">
                    {t("common.save")}
                  </button>
                </form>

                <div className="space-y-3">
                  {challenge ? (
                    <form action={updateChallengeAction} className="space-y-2.5">
                      <input type="hidden" name="challengeId" value={challenge.id} />
                      <input type="hidden" name="back" value="/admin/programs" />
                      <p className="text-xs font-semibold text-sand">{t("admin.programs.challenges")}</p>
                      <Field label={t("admin.programs.nameEn")}>
                        <input className="input" name="titleEn" defaultValue={challenge.title_en} required dir="ltr" />
                      </Field>
                      <Field label={t("admin.programs.nameAr")}>
                        <input className="input" name="titleAr" defaultValue={challenge.title_ar} required dir="rtl" />
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label={t("admin.programs.price")}>
                          <input
                            className="input"
                            name="price"
                            type="number"
                            step="0.01"
                            min={0}
                            defaultValue={(challenge.price_cents / 100).toFixed(2)}
                            dir="ltr"
                          />
                        </Field>
                        <Field label={t("admin.programs.threshold")}>
                          <input
                            className="input"
                            name="threshold"
                            type="number"
                            step="1"
                            min={1}
                            max={100}
                            defaultValue={challenge.refund_threshold_pct}
                            dir="ltr"
                          />
                        </Field>
                      </div>
                      <Field label={t("common.status")}>
                        <select className="input" name="status" defaultValue={challenge.status}>
                          <option value="open">{t("common.open")}</option>
                          <option value="closed">{t("common.closed")}</option>
                        </select>
                      </Field>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted">
                          <Money cents={challenge.price_cents} currency={challenge.currency} /> ·{" "}
                          {t("challenges.days", { n: challenge.duration_days })}
                        </span>
                        <button type="submit" className="btn-primary btn-sm">
                          {t("common.save")}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                    {level.workout_program_id ? (
                      <Link href={`/admin/programs/workout/${level.workout_program_id}`} className="btn-ghost btn-sm">
                        {t("admin.programs.workouts")}
                      </Link>
                    ) : null}
                    {level.nutrition_program_id ? (
                      <Link href={`/admin/programs/nutrition/${level.nutrition_program_id}`} className="btn-ghost btn-sm">
                        {t("admin.programs.nutrition")}
                      </Link>
                    ) : null}
                    <StatusBadge status={challenge?.status === "closed" ? "Rejected" : "Approved"} label={challenge?.status ?? "—"} />
                  </div>
                </div>
              </div>
            </details>
          );
        })}
      </section>
    </div>
  );
}
