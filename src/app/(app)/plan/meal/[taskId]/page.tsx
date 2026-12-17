import Link from "next/link";
import { notFound } from "next/navigation";
import { get, parseJson } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, statusKey } from "@/lib/i18n";
import {
  foodAnalysis,
  latestSubmission,
  mealById,
  mealItems,
  mediaUrlsFor,
  plannedMatchItems,
  taskContext,
} from "@/lib/submissions";
import { compareMeal } from "@/lib/ai/match";
import { mealTargets, type Enrollment } from "@/lib/plans";
import { verificationBundleForSubmission } from "@/lib/verification/jobs";
import { MealItemsEditor } from "@/components/meal-items-editor";
import { completeTaskAction } from "@/app/actions/client";
import { Field, MetricBar, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

type MealItemJson = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

/** Items may be stored as a bare array or as `{ items: [...] }` depending on the
 * path that wrote them (AI detection vs. user confirmation), so both are read. */
function itemsFrom(value: unknown): MealItemJson[] {
  if (Array.isArray(value)) return value as MealItemJson[];
  if (value && typeof value === "object") {
    const items = (value as { items?: unknown }).items;
    if (Array.isArray(items)) return items as MealItemJson[];
  }
  return [];
}

export default async function MealDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ taskId: string }>;
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { taskId } = await params;
  const { msg, e } = await searchParams;

  const task = taskContext(user.id, taskId);
  if (!task) notFound();
  if (task!.kind !== "meal" || !task!.ref_id) notFound();

  const meal = mealById(task!.ref_id!);
  const items = meal ? mealItems(meal.id) : [];
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ?`,
    task!.enrollment_id
  );
  const target = enrollment ? mealTargets(enrollment, meal?.slot ?? "breakfast") : null;
  const planned = plannedMatchItems(task!.ref_id!);
  const submission = latestSubmission(task!.task_id);
  const analysis = submission ? foodAnalysis(submission.id) : null;
  const media = submission ? mediaUrlsFor(submission.id) : [];
  const isToday = task!.task_date === new Date().toISOString().slice(0, 10);
  const canUpload =
    task!.enrollment_status === "active" &&
    isToday &&
    (task!.status === "Pending" || task!.status === "Rejected");
  const canConfirm = submission?.status === "Submitted" && isToday;

  const declaredItems = itemsFrom(
    submission ? parseJson<unknown>(submission.declared, null) : null
  );
  const detectedItems = itemsFrom(analysis ? parseJson<unknown>(analysis.actual_json, null) : null);
  const actualItems = declaredItems.length > 0 ? declaredItems : detectedItems;
  const verification = submission ? verificationBundleForSubmission(submission.id) : null;
  const detectedFoods = verification?.food?.detected_foods_json
    ? (JSON.parse(verification.food.detected_foods_json) as Array<{ name: string; grams: number; calories: number }>)
    : [];
  const flagged = Boolean(verification?.upload?.suspicious);
  const comparison = compareMeal(planned, actualItems);
  const editorInitial =
    actualItems.length > 0
      ? actualItems
      : planned.map((item) => ({
          name: item.name_en ?? item.name ?? "",
          grams: item.grams,
          calories: item.calories,
          protein: item.protein,
          carbs: item.carbs,
          fat: item.fat,
        }));

  const plannedTotals = items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + item.calories,
      p: acc.p + item.protein_g,
      c: acc.c + item.carbs_g,
      f: acc.f + item.fat_g,
    }),
    { kcal: 0, p: 0, c: 0, f: 0 }
  );

  const errorMap: Record<string, string> = {
    photo_required: t("plan.needProof"),
    items_required: t("meal.itemsRequired"),
    day_closed: t("plan.locked"),
    already_approved: t("common.approved"),
    under_review: t("common.underReview"),
    upload_failed: t("common.error"),
    duplicate_upload: t("verify.duplicate"),
    rate_limited: t("verify.rateLimited"),
    media_missing: t("verify.mediaMissing"),
    image_too_large: locale === "ar" ? "حجم الصورة أكبر من 12 ميجابايت." : "Image is larger than 12 MB.",
    unsupported_type: locale === "ar" ? "صيغة الملف غير مدعومة." : "Unsupported file type.",
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        eyebrow={t("plan.day", { n: task!.day_index })}
        title={pick(locale, meal?.name_en, meal?.name_ar) ?? pick(locale, task!.title_en, task!.title_ar)}
        sub={meal?.slot}
        action={<StatusBadge status={task!.status} label={t(statusKey(task!.status))} />}
      />

      {msg === "analyzed" ? <Notice tone="good">{t("meal.analyzing")}</Notice> : null}
      {msg === "approved" ? <Notice tone="good">{t("common.approved")}</Notice> : null}
      {msg === "review" ? <Notice tone="info">{t("common.underReview")}</Notice> : null}
      {e ? <Notice tone="danger">{errorMap[e] ?? t("common.error")}</Notice> : null}

      {verification?.job ? (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">{t("verify.title")}</h2>
            <StatusBadge status={verification.job.status} />
          </div>
          <dl className="mt-3 grid gap-2 text-[11px] text-muted sm:grid-cols-2">
            <div className="flex justify-between gap-3">
              <dt>{t("analysis.provider")}</dt>
              <dd className="text-sand">{verification.food?.provider ?? verification.job.engine ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("verify.match")}</dt>
              <dd className="text-sand tabular-nums">{verification.food?.plan_match_score ?? "—"}%</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("meal.confidence")}</dt>
              <dd className="text-sand tabular-nums">{verification.food?.confidence_level ?? "—"}%</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("admin.reviews.confirmRequired")}</dt>
              <dd className="text-sand">{verification.food?.user_confirmation_required ? t("common.yes") : t("common.no")}</dd>
            </div>
          </dl>
          {detectedFoods.length > 0 ? (
            <div className="mt-3">
              <p className="text-[11px] font-semibold text-sand">{t("verify.detected")}</p>
              <ul className="mt-1 space-y-0.5 text-[11px] text-muted">
                {detectedFoods.map((item, index) => (
                  <li key={`${item.name}-${index}`} className="flex justify-between gap-2">
                    <span>{item.name}</span>
                    <span className="tabular-nums">{item.grams}g · {Math.round(item.calories)} {t("common.kcal")}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-3 space-y-2">
            {flagged ? <Notice tone="warn">{t("verify.flagged")}</Notice> : null}
            {verification.food?.status === "unavailable" ? <Notice tone="info">{t("verify.unavailable")}</Notice> : null}
            {verification.food?.user_confirmation_required ? <Notice tone="info">{t("verify.confirmHint")}</Notice> : null}
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="h2">{t("meal.plan")}</h2>
          <p className="text-[11px] text-muted tabular-nums">
            {Math.round(plannedTotals.kcal)} {t("common.kcal")} · P {Math.round(plannedTotals.p)}g · C{" "}
            {Math.round(plannedTotals.c)}g · F {Math.round(plannedTotals.f)}g
          </p>
        </div>
        <ul className="mt-3 divide-y divide-line/70">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 truncate text-sand">{pick(locale, item.name_en, item.name_ar)}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-muted">
                {item.grams}g · {Math.round(item.calories)} {t("common.kcal")}
              </span>
            </li>
          ))}
        </ul>
        {target ? (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [t("common.kcal"), target.calories],
              [t("plan.protein"), `${target.protein}g`],
              [t("plan.carbs"), `${target.carbs}g`],
              [t("plan.fat"), `${target.fat}g`],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-line bg-[var(--color-sand)]/[0.03] px-2.5 py-2">
                <p className="text-[9px] uppercase tracking-wider text-muted">{label}</p>
                <p className="mt-0.5 text-sm font-bold text-[var(--color-sand)] tabular-nums">{value}</p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {false && analysis ? (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">{t("analysis.title")}</h2>
            <StatusBadge status={submission?.status ?? "Submitted"} label={t(statusKey(submission?.status ?? "Submitted"))} />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="rounded-xl border border-line bg-ink/40 px-5 py-4 text-center">
              <p className="text-[10px] uppercase tracking-[0.14em] text-muted">{t("meal.compliance")}</p>
              <p className="mt-1 text-3xl font-extrabold text-mint tabular-nums">
                {analysis!.compliance_pct != null ? `${analysis!.compliance_pct}%` : "—"}
              </p>
              <p className="mt-1 text-[10px] text-muted">{t("analysis.provider")}: {analysis!.provider}</p>
            </div>
            <div className="space-y-2">
              {analysis!.confidence != null ? (
                <MetricBar
                  label={t("meal.confidence")}
                  value={analysis!.confidence ?? 0}
                  detail={`${analysis!.confidence}%`}
                />
              ) : null}
              <div className="grid grid-cols-2 gap-2 text-[11px] text-muted sm:grid-cols-4">
                {[
                  [t("common.kcal"), analysis!.calories],
                  [t("plan.protein"), analysis!.protein_g],
                  [t("plan.carbs"), analysis!.carbs_g],
                  [t("plan.fat"), analysis!.fat_g],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-line bg-[var(--color-sand)]/[0.03] px-2 py-1.5">
                    <p className="text-[9px] uppercase tracking-wider text-muted">{label}</p>
                    <p className="mt-0.5 text-xs font-bold text-[var(--color-sand)] tabular-nums">
                      {value != null ? Math.round(Number(value)) : "—"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {analysis!.status !== "completed" ? (
            <div className="mt-3">
              <Notice tone={analysis!.status === "unavailable" ? "info" : "warn"}>
                {analysis!.status === "unavailable"
                  ? t("meal.aiUnavailable")
                  : analysis!.status === "failed"
                    ? locale === "ar"
                      ? "تعذّر التحليل الآلي لهذه الصورة، أدخل المكوّنات يدويًا."
                      : "Automated analysis failed for this photo. Enter the items manually."
                    : t("meal.lowConfidence")}
              </Notice>
            </div>
          ) : (analysis!.confidence ?? 0) < 60 ? (
            <div className="mt-3">
              <Notice tone="warn">{t("meal.lowConfidence")}</Notice>
            </div>
          ) : null}

          {comparison.comparisons.length > 0 ? (
            <div className="mt-4 overflow-hidden rounded-xl border border-line">
              <table className="w-full text-[11px]">
                <thead className="bg-[var(--color-sand)]/[0.04] text-muted">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">{t("analysis.planned")}</th>
                    <th className="px-3 py-2 text-start font-semibold">{t("common.actual")}</th>
                    <th className="px-3 py-2 text-end font-semibold">{t("analysis.delta")}</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.comparisons.map((row) => (
                    <tr key={row.plannedName} className="border-t border-line/70">
                      <td className="px-3 py-2 text-sand">{row.plannedName}</td>
                      <td className="px-3 py-2 text-muted">
                        {row.actualName ? `${row.actualName} · ${row.actualGrams}g` : "—"}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        <span className={row.matchScore >= 75 ? "text-mint" : row.matchScore > 0 ? "text-amber" : "text-danger"}>
                          {row.matchScore}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {media.length > 0 ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {media.map((item) =>
                item.mime.startsWith("video/") ? (
                  <video key={item.id} src={item.url} controls className="w-full rounded-xl border border-line" />
                ) : (
                  <a key={item.id} href={item.url} target="_blank" rel="noreferrer noopener">
                    <img
                      src={item.url}
                      alt={t("common.photo")}
                      className="w-full rounded-xl border border-line object-cover"
                    />
                  </a>
                )
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {false && submission?.review_note ? (
        <Notice tone={submission!.status === "Rejected" ? "danger" : "good"}>{submission!.review_note}</Notice>
      ) : null}

      {false && submission && analysis && (canConfirm || submission!.status === "Under Review") ? (
        <section className="card">
          <MealItemsEditor
            initial={editorInitial}
            submissionId={submission!.id}
            taskId={task!.task_id}
            disabled={!canConfirm}
            labels={{
              actual: t("meal.actual"),
              hint: t("meal.actualHint"),
              add: t("meal.addItem"),
              remove: t("meal.removeItem"),
              submit: t("meal.submitForReview"),
              name: t("analysis.planned"),
              grams: t("common.grams"),
              kcal: t("common.kcal"),
              protein: t("plan.protein"),
              carbs: t("plan.carbs"),
              fat: t("plan.fat"),
              note: t("common.notes"),
              total: t("common.total"),
            }}
          />
        </section>
      ) : null}

      {canUpload ? (
        <form action={completeTaskAction} className="card">
          <input type="hidden" name="taskId" value={task!.task_id} />
          <h2 className="h2">{locale === "ar" ? "إنجاز الوجبة" : "Complete meal"}</h2>
          <button type="submit" className="btn-primary mt-4 w-full">
            {locale === "ar" ? "أكملت الوجبة" : "Meal complete"}
          </button>
        </form>
      ) : task!.status === "Approved" ? (
        <Notice tone="good">{locale === "ar" ? "تم تسجيل الوجبة كمكتملة." : "Meal marked complete."}</Notice>
      ) : null}

      {!isToday ? <Notice tone="info">{t("plan.locked")}</Notice> : null}

      <Link href={`/plan?day=${task!.day_index}`} className="btn-ghost btn-sm">
        {t("common.back")}
      </Link>
    </div>
  );
}
