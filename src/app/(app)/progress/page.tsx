import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { getLatestEnrollment, getLiveEnrollment } from "@/lib/plans";
import { signedUrl } from "@/lib/storage";
import { computeSummary, pct } from "@/lib/adherence";
import { logWeightAction, uploadProgressPhotoAction } from "@/app/actions/client";
import { BeforeAfter } from "@/components/before-after";
import { Bars, Empty, Field, MetricBar, Notice, PageHeader, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const enrollment = getLiveEnrollment(user.id) ?? getLatestEnrollment(user.id);
  if (!enrollment) {
    return (
      <div>
        <PageHeader eyebrow={t("app.name")} title={t("progress.title")} />
        <Empty
          title={t("dash.noChallenge")}
          body={t("dash.noChallengeBody")}
          action={t("dash.chooseChallenge")}
          href="/challenges"
        />
      </div>
    );
  }

  const summary = computeSummary(enrollment.id);
  const records = all<{
    recorded_on: string;
    day_index: number;
    weight_kg: number | null;
    water_ml: number | null;
    activity_min: number | null;
    notes: string | null;
  }>(
    `SELECT recorded_on, day_index, weight_kg, water_ml, activity_min, notes
       FROM progress_records WHERE enrollment_id = ? ORDER BY recorded_on DESC LIMIT 60`,
    enrollment.id
  );
  const weights = records
    .filter((row) => row.weight_kg != null)
    .slice()
    .reverse();
  const photos = all<{ id: string; media_id: string; captured_on: string; kind: string }>(
    `SELECT id, media_id, captured_on, kind FROM progress_photos WHERE enrollment_id = ?
      ORDER BY captured_on ASC`,
    enrollment.id
  );
  const initialWeight = enrollment.initial_weight_kg ?? weights[0]?.weight_kg ?? null;
  const currentWeight = weights[weights.length - 1]?.weight_kg ?? initialWeight;
  const change =
    initialWeight != null && currentWeight != null
      ? Math.round((currentWeight - initialWeight) * 10) / 10
      : null;
  const weightSeries = weights.slice(-14).map((row) => row.weight_kg ?? 0);
  const minW = Math.min(...weightSeries, initialWeight ?? 0);
  const maxW = Math.max(...weightSeries, currentWeight ?? 0);
  const normalizedSeries = weightSeries.map((w) =>
    maxW === minW ? 50 : 15 + ((w - minW) / (maxW - minW)) * 80
  );

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={t("app.name")} title={t("progress.title")} sub={t("progress.notCriterion")} />
      {msg ? <Notice tone="good">{t("common.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{t("common.error")}</Notice> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("progress.starting")} value={initialWeight != null ? `${initialWeight} kg` : "—"} />
        <Stat label={t("progress.current")} value={currentWeight != null ? `${currentWeight} kg` : "—"} />
        <Stat
          label={t("progress.change")}
          value={change != null ? `${change > 0 ? "+" : ""}${change} kg` : "—"}
          tone={change == null ? "default" : change === 0 ? "default" : change < 0 ? "good" : "warn"}
        />
        <Stat label={t("dash.commitment")} value={`${summary.score}%`} tone={summary.score >= 80 ? "good" : "warn"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className="card">
          <h2 className="h2">{t("progress.chart")}</h2>
          {weightSeries.length >= 2 ? (
            <>
              <div className="mt-4">
                <Bars values={normalizedSeries} labels={weights.slice(-14).map((row) => `D${row.day_index}`)} />
              </div>
              <p className="mt-2 text-[10px] text-muted">
                {minW} kg → {maxW} kg
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">{t("common.noData")}</p>
          )}
          <form action={logWeightAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
            <div className="min-w-[140px] flex-1">
              <Field label={t("progress.logWeight")}>
                <input className="input" name="weight" type="number" step="0.1" min={30} max={350} required dir="ltr" placeholder="kg" />
              </Field>
            </div>
            <button type="submit" className="btn-primary btn-sm">
              {t("common.save")}
            </button>
          </form>
          <p className="mt-2 text-[10px] leading-relaxed text-muted">{t("progress.notCriterion")}</p>
        </section>

        <div className="space-y-4">
          <section className="card">
            <h2 className="h2">{t("report.overall")}</h2>
            <div className="mt-3 space-y-3">
              <MetricBar label={t("dash.workoutCompletion")} value={pct(summary.workout)} detail={`${Math.round(summary.workout.earned)}/${Math.round(summary.workout.available)}`} />
              <MetricBar label={t("dash.nutritionCompliance")} value={pct(summary.nutrition)} detail={`${Math.round(summary.nutrition.earned)}/${Math.round(summary.nutrition.available)}`} />
            </div>
            <Link href="/reports" className="btn-ghost btn-sm mt-4">
              {t("report.title")}
            </Link>
          </section>

          <section className="card">
            <h2 className="h2">{t("progress.uploadPhoto")}</h2>
            <form action={uploadProgressPhotoAction} className="mt-3 space-y-2">
              <Field label={t("common.photo")} hint="JPG · PNG · WEBP">
                <input className="input" type="file" name="photo" accept="image/*" capture="environment" required />
              </Field>
              <Field label={t("common.details")}>
                <select className="input" name="kind" defaultValue="front">
                  <option value="front">{t("ob.front")}</option>
                  <option value="side">{t("ob.side")}</option>
                  <option value="back">{t("ob.back")}</option>
                </select>
              </Field>
              <button type="submit" className="btn-primary btn-sm w-full">
                {t("common.upload")}
              </button>
            </form>
          </section>
        </div>
      </div>

      <section className="card">
        <h2 className="h2">{t("progress.photos")}</h2>
        <p className="mt-1 text-xs text-muted">{t("progress.notCriterion")}</p>
        {photos.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("progress.noPhotos")}</p>
        ) : (
          <>
            <div className="mt-4 grid max-w-md gap-3">
              {photos.length >= 2 ? (
                <BeforeAfter
                  before={signedUrl(photos[0].media_id)}
                  after={signedUrl(photos[photos.length - 1].media_id)}
                  beforeLabel={`${t("progress.starting")} · ${photos[0].captured_on}`}
                  afterLabel={`${t("common.today")} · ${photos[photos.length - 1].captured_on}`}
                />
              ) : null}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {photos.map((photo) => (
                <a
                  key={photo.id}
                  href={signedUrl(photo.media_id)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="group relative overflow-hidden rounded-xl border border-line"
                >
                  <img
                    src={signedUrl(photo.media_id)}
                    alt={photo.kind}
                    className="h-28 w-full object-cover transition group-hover:scale-105"
                  />
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-white">
                    {photo.captured_on.slice(5)}
                  </span>
                </a>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="card overflow-x-auto p-0">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="bg-[var(--color-sand)]/[0.04] text-[10px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.date")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.weight")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("plan.water")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("plan.activity")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.notes")}</th>
            </tr>
          </thead>
          <tbody>
            {records.map((row) => (
              <tr key={row.recorded_on} className="table-row">
                <td className="px-3 py-2.5 text-muted">
                  {row.recorded_on} · D{row.day_index}
                </td>
                <td className="px-3 py-2.5 text-sand tabular-nums">{row.weight_kg ?? "—"}</td>
                <td className="px-3 py-2.5 text-muted tabular-nums">{row.water_ml ? `${row.water_ml} ml` : "—"}</td>
                <td className="px-3 py-2.5 text-muted tabular-nums">{row.activity_min ? `${row.activity_min} min` : "—"}</td>
                <td className="max-w-[240px] truncate px-3 py-2.5 text-muted">{row.notes ?? "—"}</td>
              </tr>
            ))}
            {records.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  {t("common.noData")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
