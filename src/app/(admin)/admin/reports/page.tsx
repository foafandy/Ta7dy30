import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { computeSummary } from "@/lib/adherence";
import { Bars, Money, PageHeader, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);

  const revenue =
    get<{ total: number }>(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM payments WHERE status='paid'`)?.total ?? 0;
  const refunded =
    get<{ total: number }>(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM refund_transactions WHERE status='completed'`)?.total ?? 0;
  const byLevel = all<{ code: string; name_en: string; name_ar: string; n: number; avg_score: number | null }>(
    `SELECT l.code, l.name_en, l.name_ar, COUNT(e.id) AS n, AVG(e.final_score) AS avg_score
       FROM fitness_levels l LEFT JOIN challenge_enrollments e ON e.level_id = l.id
      GROUP BY l.id ORDER BY l.sort_order`
  );
  const completed = all<{
    id: string;
    user_id: string;
    final_score: number | null;
    refund_state: string;
    email: string;
    full_name: string | null;
    closed_at: string | null;
  }>(
    `SELECT e.id, e.user_id, e.final_score, e.refund_state, u.email, p.full_name, e.closed_at
       FROM challenge_enrollments e JOIN users u ON u.id = e.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE e.status = 'completed' ORDER BY e.closed_at DESC LIMIT 100`
  );
  const activeIds = all<{ id: string }>(`SELECT id FROM challenge_enrollments WHERE status='active'`);
  const live = activeIds.map((row) => computeSummary(row.id).score);
  const allScores = [...completed.map((row) => row.final_score ?? 0), ...live];
  const avg = allScores.length ? Math.round((allScores.reduce((s, n) => s + n, 0) / allScores.length) * 10) / 10 : 0;
  const bands = [
    { label: "0-49", min: 0, max: 49.99 },
    { label: "50-64", min: 50, max: 64.99 },
    { label: "65-79", min: 65, max: 79.99 },
    { label: "80-89", min: 80, max: 89.99 },
    { label: "90-100", min: 90, max: 100 },
  ].map((band) => ({
    ...band,
    count: allScores.filter((score) => score >= band.min && score <= band.max).length,
  }));
  const maxBand = Math.max(1, ...bands.map((band) => band.count));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={t("admin.badge")}
        title={t("admin.reports.title")}
        action={
          <Link href="/admin/reports/export" className="btn-ghost btn-sm" prefetch={false}>
            {t("admin.reports.export")}
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("admin.overview.avgAdherence")} value={`${avg}%`} tone={avg >= 80 ? "good" : avg >= 50 ? "warn" : "bad"} />
        <Stat label={t("admin.overview.revenue")} value={<Money cents={revenue} currency="USD" />} />
        <Stat label={t("admin.overview.refundsTotal")} value={<Money cents={refunded} currency="USD" />} tone="warn" />
        <Stat label={t("admin.overview.net")} value={<Money cents={revenue - refunded} currency="USD" />} tone="good" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("admin.reports.adherence")}</h2>
          <p className="mt-1 text-xs text-muted">{allScores.length} {t("common.users")}</p>
          <div className="mt-4">
            <Bars values={bands.map((band) => (band.count / maxBand) * 100)} labels={bands.map((band) => band.label)} />
          </div>
          <ul className="mt-3 grid grid-cols-5 gap-1 text-center text-[10px] text-muted">
            {bands.map((band) => (
              <li key={band.label}>
                <b className="block text-sm text-sand tabular-nums">{band.count}</b>
                {band.label}
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 className="h2">{t("admin.programs.levels")}</h2>
          <ul className="mt-3 divide-y divide-line/70">
            {byLevel.map((row) => (
              <li key={row.code} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <span className="min-w-0">
                  <b className="text-mint">{row.code}</b>{" "}
                  <span className="text-sand">{pick(locale, row.name_en, row.name_ar)}</span>
                </span>
                <span className="shrink-0 text-muted tabular-nums">
                  {row.n} · {row.avg_score != null ? `${Math.round(row.avg_score)}%` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card overflow-x-auto p-0">
        <table className="w-full min-w-[620px] text-xs">
          <thead className="bg-[var(--color-sand)]/[0.04] text-[10px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.user")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("results.finalScore")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("nav.refund")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.date")}</th>
            </tr>
          </thead>
          <tbody>
            {completed.map((row) => (
              <tr key={row.id} className="table-row">
                <td className="px-3 py-2.5">
                  <Link href={`/admin/users/${row.user_id}`} className="text-sand hover:text-mint">
                    {row.full_name || row.email}
                  </Link>
                </td>
                <td className="px-3 py-2.5 tabular-nums text-sand">{row.final_score ?? "—"}%</td>
                <td className="px-3 py-2.5 text-muted">{row.refund_state}</td>
                <td className="px-3 py-2.5 text-muted">{row.closed_at?.slice(0, 10) ?? "—"}</td>
              </tr>
            ))}
            {completed.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-muted">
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
