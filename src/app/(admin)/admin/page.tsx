import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, refundStateKey } from "@/lib/i18n";
import { computeSummary } from "@/lib/adherence";
import { Money, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { IconArrow } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);

  const totalUsers = get<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE role = 'client'`)?.n ?? 0;
  const activeChallenges =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM challenge_enrollments WHERE status = 'active'`)?.n ?? 0;
  const completedChallenges =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM challenge_enrollments WHERE status = 'completed'`)?.n ?? 0;
  const eligibleRefunds =
    get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM challenge_enrollments WHERE refund_state IN ('eligible','pending_final_review','approved')`
    )?.n ?? 0;
  const pendingReviews =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM daily_tasks WHERE status = 'Under Review'`)?.n ?? 0;
  const pendingPayments =
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM payments WHERE status = 'pending'`)?.n ?? 0;
  const revenue =
    get<{ total: number }>(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM payments WHERE status = 'paid'`)?.total ?? 0;
  const refunded =
    get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_cents),0) AS total FROM refund_transactions WHERE status = 'completed'`
    )?.total ?? 0;

  const active = all<{ id: string }>(`SELECT id FROM challenge_enrollments WHERE status = 'active' LIMIT 200`);
  const liveScores = active.map((row) => computeSummary(row.id).score).filter((n) => n > 0);
  const completedScores = all<{ final_score: number }>(
    `SELECT final_score FROM challenge_enrollments WHERE status = 'completed' AND final_score IS NOT NULL`
  ).map((r) => r.final_score);
  const allScores = [...liveScores, ...completedScores];
  const avg = allScores.length ? Math.round((allScores.reduce((s, n) => s + n, 0) / allScores.length) * 10) / 10 : 0;

  const recent = all<{
    id: string;
    action: string;
    entity: string;
    entity_id: string | null;
    created_at: string;
    actor_role: string | null;
  }>(`SELECT id, action, entity, entity_id, created_at, actor_role FROM audit_logs ORDER BY created_at DESC LIMIT 8`);

  const attention = all<{
    id: string;
    email: string;
    full_name: string | null;
    refund_state: string;
    final_score: number | null;
  }>(
    `SELECT e.id, u.email, p.full_name, e.refund_state, e.final_score
       FROM challenge_enrollments e JOIN users u ON u.id = e.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE e.refund_state IN ('pending_final_review','eligible')
      ORDER BY e.updated_at DESC LIMIT 5`
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={t("app.name")}
        title={t("admin.overview.title")}
        sub={t("admin.reports.adherence")}
        action={
          <Link href="/admin/reviews" className="btn-primary btn-sm">
            {t("admin.nav.reviews")} ({pendingReviews})
            <IconArrow width={15} height={15} />
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("admin.overview.totalUsers")} value={totalUsers} />
        <Stat label={t("admin.overview.activeChallenges")} value={activeChallenges} tone="good" />
        <Stat label={t("admin.overview.completed")} value={completedChallenges} />
        <Stat
          label={t("admin.overview.avgAdherence")}
          value={`${avg}%`}
          tone={avg >= 80 ? "good" : avg >= 50 ? "warn" : "bad"}
          sub={`${allScores.length} ${t("common.users").toLowerCase()}`}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("admin.overview.eligibleRefunds")} value={eligibleRefunds} tone={eligibleRefunds ? "warn" : "default"} />
        <Stat label={t("admin.overview.revenue")} value={<Money cents={revenue} currency="USD" />} />
        <Stat label={t("admin.overview.refundsTotal")} value={<Money cents={refunded} currency="USD" />} tone="warn" />
        <Stat label={t("admin.overview.net")} value={<Money cents={revenue - refunded} currency="USD" />} tone="good" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="h2">{t("admin.overview.needsAttention")}</h2>
            <span className="chip">{t("admin.nav.refunds")}</span>
          </div>
          <div className="mt-3 space-y-2">
            <Link
              href="/admin/reviews"
              className="flex items-center justify-between gap-2 rounded-xl border border-line bg-ink/40 px-3.5 py-3 text-sm hover:border-mint/35"
            >
              <span className="text-sand">{t("admin.overview.pendingReviews")}</span>
              <span className="font-bold text-amber tabular-nums">{pendingReviews}</span>
            </Link>
            <Link
              href="/admin/payments"
              className="flex items-center justify-between gap-2 rounded-xl border border-line bg-ink/40 px-3.5 py-3 text-sm hover:border-mint/35"
            >
              <span className="text-sand">{t("admin.payments.noPending")}</span>
              <span className="font-bold text-amber tabular-nums">{pendingPayments}</span>
            </Link>
            {attention.length === 0 ? (
              <p className="px-1 py-2 text-xs text-muted">{t("admin.refunds.noRequests")}</p>
            ) : (
              <div className="divide-y divide-line/70 rounded-xl border border-line">
                {attention.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                    <span className="min-w-0 truncate text-sand">{row.full_name || row.email}</span>
                    <StatusBadge status={row.refund_state === "not_eligible" ? "Rejected" : "Approved"} label={t(refundStateKey(row.refund_state))} />
                  </div>
                ))}
                <Link href="/admin/refunds" className="block px-3.5 py-2.5 text-[11px] font-semibold text-mint">
                  {t("admin.refunds.title")} →
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <h2 className="h2">{t("admin.overview.recent")}</h2>
          <ul className="mt-3 divide-y divide-line/70">
            {recent.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-[11px]">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-sand">{row.action}</span>
                  <span className="text-muted">{row.entity}</span>
                </span>
                <span className="shrink-0 text-muted">{new Date(row.created_at).toLocaleString(locale)}</span>
              </li>
            ))}
            {recent.length === 0 ? <li className="py-3 text-xs text-muted">{t("admin.settings.noAudit")}</li> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
