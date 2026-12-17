import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { workoutExercises } from "@/lib/submissions";
import {
  addExerciseAction,
  deleteExerciseAction,
  updateExerciseAction,
  updateWorkoutDayAction,
} from "@/app/actions/admin";
import { Field, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminWorkoutEditor({
  params,
  searchParams,
}: {
  params: Promise<{ programId: string }>;
  searchParams: Promise<{ day?: string; msg?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { programId } = await params;
  const { day, msg } = await searchParams;

  const program = get<{ id: string; name_en: string; name_ar: string; level_code: string; level_en: string; level_ar: string }>(
    `SELECT p.id, p.name_en, p.name_ar, l.code AS level_code, l.name_en AS level_en, l.name_ar AS level_ar
       FROM workout_programs p JOIN fitness_levels l ON l.id = p.level_id WHERE p.id = ?`,
    programId
  );
  if (!program) notFound();

  const days = all<{
    id: string;
    day_number: number;
    is_rest_day: number;
    title_en: string;
    title_ar: string;
    focus_en: string | null;
    focus_ar: string | null;
  }>(`SELECT * FROM workout_days WHERE program_id = ? ORDER BY day_number`, programId);
  const selectedNumber = Math.min(30, Math.max(1, Number(day) || 1));
  const selected = days.find((row) => row.day_number === selectedNumber) ?? days[0];
  const exercises = selected ? workoutExercises(selected.id) : [];
  const back = `/admin/programs/workout/${programId}?day=${selectedNumber}`;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`${program.level_code} · ${pick(locale, program.level_en, program.level_ar)}`}
        title={pick(locale, program.name_en, program.name_ar)}
        sub={t("admin.programs.workouts")}
        action={
          <Link href="/admin/programs" className="btn-ghost btn-sm">
            {t("common.back")}
          </Link>
        }
      />
      {msg ? <Notice tone="good">{t("admin.programs.saved")}</Notice> : null}

      <div className="scroll-x -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {days.map((row) => (
          <Link
            key={row.id}
            href={`/admin/programs/workout/${programId}?day=${row.day_number}`}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-xs font-bold tabular-nums transition ${
              row.day_number === selectedNumber
                ? "border-mint/50 bg-mint/15 text-mint"
                : row.is_rest_day
                  ? "border-line/60 text-muted/60"
                  : "border-line text-muted hover:border-mint/30"
            }`}
          >
            {row.day_number}
          </Link>
        ))}
      </div>

      {selected ? (
        <>
          <section className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h2">{t("admin.programs.day", { n: selected.day_number })}</h2>
              <StatusBadge
                status={selected.is_rest_day ? "Pending" : "Approved"}
                label={selected.is_rest_day ? t("admin.programs.restDay") : t("common.active")}
              />
            </div>
            <form action={updateWorkoutDayAction} className="mt-3 space-y-2.5">
              <input type="hidden" name="dayId" value={selected.id} />
              <input type="hidden" name="back" value={back} />
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={t("admin.programs.nameEn")}>
                  <input className="input" name="titleEn" defaultValue={selected.title_en} dir="ltr" />
                </Field>
                <Field label={t("admin.programs.nameAr")}>
                  <input className="input" name="titleAr" defaultValue={selected.title_ar} dir="rtl" />
                </Field>
                <Field label={locale === "ar" ? "التركيز (إنجليزي)" : "Focus (English)"}>
                  <input className="input" name="focusEn" defaultValue={selected.focus_en ?? ""} dir="ltr" />
                </Field>
                <Field label={locale === "ar" ? "التركيز (عربي)" : "Focus (Arabic)"}>
                  <input className="input" name="focusAr" defaultValue={selected.focus_ar ?? ""} dir="rtl" />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted">
                <input type="checkbox" name="isRest" defaultChecked={Boolean(selected.is_rest_day)} className="accent-[#0f7c4b]" />
                {t("admin.programs.restDay")}
              </label>
              <button type="submit" className="btn-primary btn-sm">
                {t("common.save")}
              </button>
            </form>
          </section>

          <section className="card">
            <h2 className="h2">{t("admin.programs.exercises")}</h2>
            <div className="mt-3 space-y-2">
              {exercises.map((exercise) => (
                <details key={exercise.id} className="rounded-xl border border-line bg-ink/40 px-3 py-2.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-sand">{pick(locale, exercise.name_en, exercise.name_ar)}</span>
                    <span className="shrink-0 text-[10px] text-muted">
                      {exercise.sets} × {exercise.reps}
                    </span>
                  </summary>
                  <form action={updateExerciseAction} className="mt-3 space-y-2 border-t border-line pt-3">
                    <input type="hidden" name="exerciseId" value={exercise.id} />
                    <input type="hidden" name="back" value={back} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label={t("admin.programs.nameEn")}>
                        <input className="input" name="nameEn" defaultValue={exercise.name_en} dir="ltr" />
                      </Field>
                      <Field label={t("admin.programs.nameAr")}>
                        <input className="input" name="nameAr" defaultValue={exercise.name_ar} dir="rtl" />
                      </Field>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <Field label={t("admin.programs.sets")}>
                        <input className="input" name="sets" type="number" min={1} max={20} defaultValue={exercise.sets} dir="ltr" />
                      </Field>
                      <Field label={t("admin.programs.reps")}>
                        <input className="input" name="reps" defaultValue={exercise.reps} dir="ltr" />
                      </Field>
                      <Field label={t("admin.programs.restSeconds")}>
                        <input className="input" name="rest" type="number" min={0} max={600} defaultValue={exercise.rest_seconds} dir="ltr" />
                      </Field>
                    </div>
                    <Field label={t("admin.programs.video")}>
                      <input className="input" name="video" defaultValue={exercise.video_url ?? ""} dir="ltr" />
                    </Field>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label={locale === "ar" ? "تعليمات (إنجليزي)" : "Instructions (English)"}>
                        <textarea className="input min-h-16" name="instructionsEn" defaultValue={exercise.instructions_en ?? ""} dir="ltr" />
                      </Field>
                      <Field label={locale === "ar" ? "تعليمات (عربي)" : "Instructions (Arabic)"}>
                        <textarea className="input min-h-16" name="instructionsAr" defaultValue={exercise.instructions_ar ?? ""} dir="rtl" />
                      </Field>
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" className="btn-primary btn-sm">
                        {t("common.save")}
                      </button>
                      <span className="flex-1" />
                    </div>
                  </form>
                  <form action={deleteExerciseAction} className="mt-2">
                    <input type="hidden" name="exerciseId" value={exercise.id} />
                    <input type="hidden" name="back" value={back} />
                    <button type="submit" className="btn-danger btn-sm">
                      {t("common.delete")}
                    </button>
                  </form>
                </details>
              ))}
              {exercises.length === 0 ? <p className="text-xs text-muted">{t("common.noData")}</p> : null}
            </div>

            <details className="mt-3 rounded-xl border border-mint/25 bg-mint/[0.05] px-3 py-2.5">
              <summary className="cursor-pointer list-none text-xs font-semibold text-mint">
                + {t("admin.programs.addExercise")}
              </summary>
              <form action={addExerciseAction} className="mt-3 space-y-2">
                <input type="hidden" name="dayId" value={selected.id} />
                <input type="hidden" name="back" value={back} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label={t("admin.programs.nameEn")}>
                    <input className="input" name="nameEn" required dir="ltr" />
                  </Field>
                  <Field label={t("admin.programs.nameAr")}>
                    <input className="input" name="nameAr" required dir="rtl" />
                  </Field>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Field label={t("admin.programs.sets")}>
                    <input className="input" name="sets" type="number" defaultValue={3} dir="ltr" />
                  </Field>
                  <Field label={t("admin.programs.reps")}>
                    <input className="input" name="reps" defaultValue="10-12" dir="ltr" />
                  </Field>
                  <Field label={t("admin.programs.restSeconds")}>
                    <input className="input" name="rest" type="number" defaultValue={60} dir="ltr" />
                  </Field>
                </div>
                <Field label={t("admin.programs.video")}>
                  <input className="input" name="video" dir="ltr" placeholder="https://…" />
                </Field>
                <button type="submit" className="btn-primary btn-sm">
                  {t("common.save")}
                </button>
              </form>
            </details>
          </section>
        </>
      ) : null}
    </div>
  );
}
