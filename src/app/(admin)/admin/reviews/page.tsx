import Link from "next/link";
import { all, parseJson } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, statusKey } from "@/lib/i18n";
import { foodAnalysis, mediaUrlsFor, workoutAnalysis } from "@/lib/submissions";
import { verificationBundleForSubmission } from "@/lib/verification/jobs";
import { poseEngineStatus } from "@/lib/verification/pose";
import {
  requestNewPhotoAdminAction,
  reviewSubmissionAdminAction,
} from "@/app/actions/admin";
import { Field, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

type FoodItemRow = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export default async function AdminReviewsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { filter, msg, e } = await searchParams;
  const scope = filter === "all" ? "all" : "pending";
  const pose = poseEngineStatus();

  const rows = all<{
    id: string;
    status: string;
    submitted_at: string;
    note: string | null;
    attempt: number;
    task_id: string;
    day_index: number;
    kind: string;
    title_en: string;
    title_ar: string;
    email: string;
    full_name: string | null;
    user_id: string;
  }>(
    `SELECT s.id, s.status, s.submitted_at, s.note, s.attempt, s.task_id, t.day_index, t.kind,
            t.title_en, t.title_ar, u.email, p.full_name, u.id AS user_id
       FROM task_submissions s
       JOIN daily_tasks t ON t.id = s.task_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE s.attempt = (SELECT MAX(attempt) FROM task_submissions WHERE task_id = s.task_id)
        AND t.kind IN ('meal','workout')
        AND (? = 'all' OR s.status IN ('Submitted','Under Review'))
      ORDER BY s.submitted_at DESC LIMIT 40`,
    scope
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={t("admin.badge")}
        title={t("admin.reviews.title")}
        sub={`${rows.length} ${t("admin.reviews.pending")}`}
        action={
          <div className="flex gap-1">
            <Link href="/admin/reviews" className={`btn-sm ${scope === "pending" ? "btn-primary" : "btn-ghost"}`}>
              {t("admin.reviews.pending")}
            </Link>
            <Link href="/admin/reviews?filter=all" className={`btn-sm ${scope === "all" ? "btn-primary" : "btn-ghost"}`}>
              {t("admin.reviews.all")}
            </Link>
          </div>
        }
      />
      {msg ? (
        <Notice tone="good">
          {msg === "approved"
            ? t("admin.reviews.approved")
            : msg === "rejected"
              ? t("admin.reviews.rejected")
              : t("admin.reviews.newPhotoSent")}
        </Notice>
      ) : null}
      {e ? <Notice tone="danger">{t("common.error")}</Notice> : null}

      {!pose.enabled ? (
        <Notice tone="info">
          {locale === "ar"
            ? `محرك تحليل الحركة غير مُهيأ (${pose.reason ?? "—"}). فيديوهات التمارين تُوجَّه للمراجعة البشرية تلقائيًا، ولن تُعتمد آليًا.`
            : `Pose engine is not configured (${pose.reason ?? "—"}). Workout videos are routed to human review and never auto-verified.`}
        </Notice>
      ) : null}

      {rows.length === 0 ? <Notice tone="info">{t("admin.reviews.noSubmissions")}</Notice> : null}

      <div className="space-y-3">
        {rows.map((row) => {
          const media = mediaUrlsFor(row.id);
          const food = row.kind === "meal" ? foodAnalysis(row.id) : null;
          const workout = row.kind === "workout" ? workoutAnalysis(row.id) : null;
          const bundle = verificationBundleForSubmission(row.id);
          const decided = row.status === "Approved" || row.status === "Rejected";
          const findings =
            parseJson<{ findings?: Array<{ code: string; severity: string; detail: string }> }>(
              bundle.upload?.findings_json ?? null,
              {}
            ).findings ?? [];
          const planned = parseJson<FoodItemRow[]>(food?.planned_json ?? null, []);
          const detected = parseJson<FoodItemRow[]>(bundle.food?.detected_foods_json ?? null, []);
          const missing = parseJson<string[]>(bundle.food?.missing_items_json ?? null, []);
          const additional = parseJson<string[]>(bundle.food?.additional_items_json ?? null, []);
          const movement = parseJson<{
            framesAnalyzed?: number;
            posesDetected?: number;
            amplitude?: number;
            declaredReps?: number | null;
            declaredSets?: number;
            angleSeries?: Array<{ t: number; angle: number | null }>;
          }>(bundle.workout?.report_json ?? null, {});
          return (
            <article key={row.id} className="card space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    {t("common.day")} {row.day_index} · {row.kind === "meal" ? t("plan.nutrition") : t("plan.workout")}
                  </p>
                  <p className="mt-1 truncate font-semibold text-[var(--color-sand)]">
                    {pick(locale, row.title_en, row.title_ar)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    <Link href={`/admin/users/${row.user_id}`} className="hover:text-mint">
                      {row.full_name || row.email}
                    </Link>{" "}
                    · {new Date(row.submitted_at).toLocaleString(locale)} · #{row.attempt}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {bundle.job ? (
                    <span className="chip border-mint/30 bg-mint/10 text-mint">
                      {t("admin.reviews.workflow")}: {bundle.job.status}
                    </span>
                  ) : null}
                  <StatusBadge status={row.status} label={t(statusKey(row.status))} />
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-muted">{t("admin.reviews.photo")}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {media.map((item) =>
                      item.mime.startsWith("video/") ? (
                        <video
                          key={item.id}
                          src={item.url}
                          controls
                          playsInline
                          className="col-span-2 w-full rounded-lg border border-line bg-black/40"
                        />
                      ) : (
                        <a key={item.id} href={item.url} target="_blank" rel="noreferrer noopener">
                          <img
                            src={item.url}
                            alt={t("common.photo")}
                            className="h-40 w-full rounded-lg border border-line object-cover"
                          />
                        </a>
                      )
                    )}
                    {media.length === 0 ? <p className="text-xs text-muted">{t("common.noData")}</p> : null}
                  </div>

                  <div className="rounded-xl border border-line bg-ink/40 p-3 text-[11px]">
                    <p className="font-semibold text-sand">{t("admin.reviews.uploadChecks")}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <span className="chip">sha256: {bundle.upload?.checksum?.slice(0, 10) ?? "—"}</span>
                      <span className="chip">
                        phash: {bundle.upload?.perceptual_hash?.slice(0, 8) ?? "—"}
                      </span>
                      <span className="chip">
                        {bundle.upload?.bytes ? `${Math.round(bundle.upload.bytes / 1024)} KB` : "—"}
                      </span>
                      <span className={`chip ${bundle.upload?.suspicious ? "border-amber/40 text-amber" : "border-mint/30 text-mint"}`}>
                        {bundle.upload?.suspicious ? t("admin.reviews.risk") : t("analysis.verified")}
                      </span>
                    </div>
                    {findings.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-muted">
                        {findings.map((finding) => (
                          <li key={finding.code} className="flex gap-2">
                            <b className={finding.severity === "high" ? "text-danger" : "text-amber"}>
                              {finding.severity}
                            </b>
                            <span>{finding.detail}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-muted">{t("admin.reviews.noRisk")}</p>
                    )}
                    {bundle.duplicates.length > 0 ? (
                      <p className="mt-2 text-amber">
                        {t("admin.reviews.duplicates")}: {bundle.duplicates.length} ·{" "}
                        {bundle.duplicates.map((d) => `${d.method} ${d.distance ?? 0}`).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-ink/40 p-3 text-[11px]">
                  <p className="font-semibold text-sand">{t("admin.reviews.verification")}</p>
                  {food ? (
                    <div className="mt-2 space-y-2 text-muted">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                        <span>{t("admin.reviews.planMatch")}</span>
                        <b className="text-end text-mint tabular-nums">{food.compliance_pct ?? "—"}%</b>
                        <span>{t("meal.confidence")}</span>
                        <b className="text-end text-sand tabular-nums">{food.confidence ?? "—"}%</b>
                        <span>{t("admin.reviews.engine")}</span>
                        <b className="text-end text-sand">
                          {bundle.food?.provider ?? food.provider}
                          {bundle.food?.model ? ` · ${bundle.food.model}` : ""}
                        </b>
                        <span>{t("common.kcal")}</span>
                        <b className="text-end text-sand tabular-nums">
                          {bundle.food?.estimated_calories ?? food.calories ?? "—"}
                        </b>
                        <span>P / C / F</span>
                        <b className="text-end text-sand tabular-nums">
                          {bundle.food?.estimated_protein ?? "—"} / {bundle.food?.estimated_carbs ?? "—"} /{" "}
                          {bundle.food?.estimated_fats ?? "—"}
                        </b>
                        <span>{t("admin.reviews.confirmRequired")}</span>
                        <b className="text-end text-sand">
                          {bundle.food?.user_confirmation_required ? t("common.yes") : t("common.no")}
                        </b>
                      </div>

                      {detected.length > 0 ? (
                        <div>
                          <p className="font-semibold text-sand">{t("admin.reviews.detectedFoods")}</p>
                          <table className="mt-1 w-full">
                            <thead className="text-[10px] uppercase text-muted">
                              <tr>
                                <th className="text-start font-medium">{t("common.name")}</th>
                                <th className="text-end font-medium">{t("common.grams")}</th>
                                <th className="text-end font-medium">{t("common.kcal")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detected.map((item, index) => (
                                <tr key={`${item.name}-${index}`} className="border-t border-line/60">
                                  <td className="py-1 text-sand">{item.name}</td>
                                  <td className="py-1 text-end tabular-nums">{item.grams}g</td>
                                  <td className="py-1 text-end tabular-nums">{item.calories}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}

                      {planned.length > 0 ? (
                        <details className="rounded-lg border border-line bg-white/40 px-2.5 py-2">
                          <summary className="cursor-pointer font-semibold text-sand">
                            {t("meal.plan")} ({planned.length})
                          </summary>
                          <ul className="mt-1 space-y-0.5">
                            {planned.map((item, index) => (
                              <li key={`${item.name}-${index}`} className="flex justify-between gap-2">
                                <span>{item.name}</span>
                                <span className="tabular-nums">
                                  {item.grams}g · {Math.round(item.calories)} kcal
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}

                      <div className="grid gap-1">
                        {missing.length > 0 ? (
                          <p className="text-amber">
                            {t("admin.reviews.missing")}: {missing.join(", ")}
                          </p>
                        ) : null}
                        {additional.length > 0 ? (
                          <p className="text-amber">
                            {t("admin.reviews.additional")}: {additional.join(", ")}
                          </p>
                        ) : null}
                      </div>
                      {food.message ? <p className="text-muted/90">{food.message}</p> : null}
                    </div>
                  ) : workout ? (
                    <div className="mt-2 space-y-2 text-muted">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                        <span>{t("analysis.verdict")}</span>
                        <b className="text-end text-sand">{bundle.job?.status ?? workout.verdict ?? "—"}</b>
                        <span>{t("admin.reviews.engine")}</span>
                        <b className="text-end text-sand">{bundle.workout?.engine ?? workout.provider}</b>
                        <span>{t("admin.reviews.detected")}</span>
                        <b className="text-end text-sand">{workout.detected_exercise ?? "—"}</b>
                        <span>{t("admin.reviews.movement")}</span>
                        <b className="text-end text-sand">{bundle.workout?.movement_pattern ?? "—"}</b>
                        <span>Match</span>
                        <b className="text-end text-sand tabular-nums">{workout.match_score ?? "—"}%</b>
                        <span>{t("meal.confidence")}</span>
                        <b className="text-end text-sand tabular-nums">{workout.confidence ?? "—"}%</b>
                        <span>{t("admin.reviews.reps")}</span>
                        <b className="text-end text-sand tabular-nums">
                          {bundle.workout?.reps_estimated ?? workout.pose_reps ?? "—"}
                        </b>
                      </div>
                      <div className="rounded-lg border border-line bg-white/40 px-2.5 py-2">
                        <p className="font-semibold text-sand">{t("admin.reviews.poseReport")}</p>
                        <p className="mt-1">
                          {t("admin.reviews.frames")}: {movement.framesAnalyzed ?? bundle.workout?.frames_analyzed ?? 0} ·{" "}
                          {t("admin.reviews.poseFound")}:{" "}
                          {bundle.workout?.pose_detected ? t("common.yes") : t("common.no")}
                          {movement.amplitude != null ? ` · ${movement.amplitude}°` : ""}
                        </p>
                        {workout.message ? <p className="mt-1 text-muted/90">{workout.message}</p> : null}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-muted">{t("analysis.noAnalysis")}</p>
                  )}
                  {row.note ? <p className="mt-2 border-t border-line pt-2 text-muted">{row.note}</p> : null}
                </div>
              </div>

              {bundle.reviews.length > 0 ? (
                <div className="rounded-xl border border-line bg-white/40 p-3 text-[11px]">
                  <p className="font-semibold text-sand">{t("admin.reviews.reviews")}</p>
                  <ul className="mt-1 space-y-0.5 text-muted">
                    {bundle.reviews.map((review) => (
                      <li key={review.id} className="flex flex-wrap justify-between gap-2">
                        <span>
                          <b className="text-sand">{review.decision}</b> · {review.reviewer_email ?? "—"}
                        </span>
                        <span>{new Date(review.created_at).toLocaleString(locale)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <form className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                <input type="hidden" name="submissionId" value={row.id} />
                <input type="hidden" name="back" value={scope === "all" ? "/admin/reviews?filter=all" : "/admin/reviews"} />
                <div className="min-w-[180px] flex-1">
                  <Field label={t("admin.reviews.note")}>
                    <input className="input" name="note" maxLength={600} placeholder="…" />
                  </Field>
                </div>
                <button
                  type="submit"
                  formAction={reviewSubmissionAdminAction}
                  name="decision"
                  value="Approved"
                  className="btn-primary btn-sm"
                  disabled={decided}
                >
                  {t("common.approve")}
                </button>
                <button
                  type="submit"
                  formAction={reviewSubmissionAdminAction}
                  name="decision"
                  value="Rejected"
                  className="btn-danger btn-sm"
                  disabled={decided}
                >
                  {t("common.reject")}
                </button>
                <button
                  type="submit"
                  formAction={requestNewPhotoAdminAction}
                  className="btn-ghost btn-sm"
                  disabled={decided}
                >
                  {t("admin.reviews.requestNewPhoto")}
                </button>
              </form>
            </article>
          );
        })}
      </div>
    </div>
  );
}
