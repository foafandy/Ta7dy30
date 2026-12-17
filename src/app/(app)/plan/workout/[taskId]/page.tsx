import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { get, parseJson } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, statusKey } from "@/lib/i18n";
import { workoutAnalysis, latestSubmission, mediaUrlsFor, taskContext, workoutExercises } from "@/lib/submissions";
import { verificationBundleForSubmission } from "@/lib/verification/jobs";
import { completeTaskAction } from "@/app/actions/client";
import { Notice, PageHeader, StatusBadge } from "@/components/ui";
import { IconCheck } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function WorkoutDetailPage({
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
  if (!task!.ref_id) redirect("/plan");

  const equipment = get<{ equipment: string | null }>(`SELECT equipment FROM user_profiles WHERE user_id = ?`, user.id)?.equipment;
  const exercises = workoutExercises(task!.ref_id!, equipment);
  const workoutDay = get<{ title_en: string; title_ar: string; is_rest_day: number; focus_en: string | null; focus_ar: string | null }>(
    `SELECT title_en, title_ar, is_rest_day, focus_en, focus_ar FROM workout_days WHERE id = ?`,
    task!.ref_id
  );
  const submission = latestSubmission(task!.task_id);
  const media = submission ? mediaUrlsFor(submission.id) : [];
  const analysis = submission ? workoutAnalysis(submission.id) : null;
  const declared = submission ? parseJson<{ sets?: number; reps?: number }>(submission.declared, {}) : {};
  const verification = submission ? verificationBundleForSubmission(submission.id) : null;
  const flagged = Boolean(verification?.upload?.suspicious);
  const isToday = task!.task_date === new Date().toISOString().slice(0, 10);
  const canSubmit =
    task!.enrollment_status === "active" &&
    isToday &&
    task!.status !== "Approved";

  const errorMap: Record<string, string> = {
    media_required: t("workout.needsMedia"),
    numbers: locale === "ar" ? "أدخل عدد مجموعات وتكرارات صحيحًا." : "Enter valid sets and reps.",
    day_closed: t("plan.locked"),
    already_approved: t("workout.alreadyApproved"),
    under_review: t("common.underReview"),
    duplicate_upload: t("verify.duplicate"),
    rate_limited: t("verify.rateLimited"),
    media_missing: t("verify.mediaMissing"),
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        eyebrow={t("plan.day", { n: task!.day_index })}
        title={pick(locale, task!.title_en, task!.title_ar)}
        sub={workoutDay ? pick(locale, workoutDay.focus_en, workoutDay.focus_ar) : undefined}
        action={<StatusBadge status={task!.status} label={t(statusKey(task!.status))} />}
      />

      {msg === "submitted" ? <Notice tone="good">{t("workout.submitted")}</Notice> : null}
      {e ? <Notice tone="danger">{errorMap[e] ?? t("common.error")}</Notice> : null}

      {verification?.job ? (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">{t("verify.title")}</h2>
            <StatusBadge status={verification.job.status} />
          </div>
          <dl className="mt-3 grid gap-2 text-[11px] text-muted sm:grid-cols-2">
            <div className="flex justify-between gap-3">
              <dt>{t("admin.reviews.engine")}</dt>
              <dd className="text-sand">{verification.workout?.engine ?? verification.job.engine ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("admin.reviews.movement")}</dt>
              <dd className="text-sand">{verification.workout?.movement_pattern ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("verify.match")}</dt>
              <dd className="text-sand tabular-nums">{verification.workout?.match_score ?? "—"}%</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("verify.reps")}</dt>
              <dd className="text-sand tabular-nums">{verification.workout?.reps_estimated ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("verify.frames")}</dt>
              <dd className="text-sand tabular-nums">{verification.workout?.frames_analyzed ?? 0}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t("meal.confidence")}</dt>
              <dd className="text-sand tabular-nums">{verification.workout?.confidence ?? "—"}%</dd>
            </div>
          </dl>
          <div className="mt-3 space-y-2">
            {flagged ? <Notice tone="warn">{t("verify.flagged")}</Notice> : null}
            {verification.workout?.status === "unavailable" ? (
              <Notice tone="info">{verification.workout.notes ?? t("verify.unavailable")}</Notice>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="card">
        <h2 className="h2">{t("workout.exercises")}</h2>
        <ul className="mt-3 divide-y divide-line/70">
          {exercises.map((exercise) => (
            <li key={exercise.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-sand">
                  {exercise.name_en}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {exercise.sets} {t("workout.sets")} × {exercise.reps} {t("workout.reps")} ·{" "}
                  {exercise.rest_seconds}s {t("workout.rest")}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted/80">
                  {pick(locale, exercise.instructions_en, exercise.instructions_ar)}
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
              ) : (
                <span className="chip shrink-0">{t("common.optional")}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {false && submission ? (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">{t("analysis.title")}</h2>
            <StatusBadge status={submission!.status} label={t(statusKey(submission!.status))} />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {t("plan.submittedOn", { date: new Date(submission!.submitted_at).toLocaleString(locale) })} ·{" "}
            {locale === "ar" ? "المجموعات" : "Sets"}: {declared.sets ?? "—"} ·{" "}
            {locale === "ar" ? "التكرارات" : "Reps"}: {declared.reps ?? "—"}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {media.map((item) =>
              item.mime.startsWith("video/") ? (
                <video
                  key={item.id}
                  src={item.url}
                  controls
                  playsInline
                  className="w-full rounded-xl border border-line bg-black/50"
                />
              ) : (
                <img
                  key={item.id}
                  src={item.url}
                  alt={t("common.photo")}
                  className="w-full rounded-xl border border-line object-cover"
                />
              )
            )}
          </div>

          {analysis ? (
            <div className="mt-4 rounded-xl border border-line bg-ink/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-sand">{t("analysis.verdict")}</p>
                <StatusBadge
                  status={analysis!.verdict ?? "Under Review"}
                  label={
                    analysis!.verdict === "Verified"
                      ? t("analysis.verified")
                      : analysis!.verdict === "Rejected"
                        ? t("analysis.rejected")
                        : t("analysis.needsReview")
                  }
                />
              </div>
              <dl className="mt-3 grid gap-2 text-[11px] text-muted sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <dt>{t("analysis.provider")}</dt>
                  <dd className="text-sand">{analysis!.provider}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>{t("meal.confidence")}</dt>
                  <dd className="text-sand tabular-nums">{analysis!.confidence ?? "—"}%</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>{t("admin.reviews.detected")}</dt>
                  <dd className="text-sand">{analysis!.detected_exercise ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>{locale === "ar" ? "مطابقة التمرين" : "Exercise match"}</dt>
                  <dd className="text-sand tabular-nums">{analysis!.match_score ?? "—"}%</dd>
                </div>
              </dl>
              {analysis!.message ? (
                <p className="mt-2 text-[11px] leading-relaxed text-muted">{analysis!.message}</p>
              ) : null}
            </div>
          ) : null}

          {submission!.review_note ? (
            <div className="mt-3">
              <Notice tone={submission!.status === "Rejected" ? "danger" : "good"}>
                {submission!.review_note}
              </Notice>
            </div>
          ) : null}
        </section>
      ) : null}

      {task!.status === "Approved" ? (
        <div className="flex items-center gap-2 rounded-xl border border-mint/25 bg-mint/[0.06] px-4 py-3 text-sm text-mint">
          <IconCheck width={17} height={17} />
          {t("workout.alreadyApproved")}
        </div>
      ) : null}

      {canSubmit ? (
        <section className="card">
          <h2 className="h2">{locale === "ar" ? "إنجاز التمرين" : "Complete workout"}</h2>
          <form action={completeTaskAction} className="mt-4">
            <input type="hidden" name="taskId" value={task!.task_id} />
            <button type="submit" className="btn-primary w-full">
              {locale === "ar" ? "أكملت التمرين" : "Workout complete"}
            </button>
          </form>
        </section>
      ) : task!.status !== "Approved" ? (
        <Notice tone="info">
          {task!.enrollment_status !== "active"
            ? t("plan.locked")
            : !isToday
              ? t("workout.waiting")
              : (locale === "ar" ? "أكمل التمرين لتسجيل إنجازه." : "Complete the workout to mark it done.")}
        </Notice>
      ) : null}

      <Link href={`/plan?day=${task!.day_index}`} className="btn-ghost btn-sm">
        {t("common.back")}
      </Link>
    </div>
  );
}
