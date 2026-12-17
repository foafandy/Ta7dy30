import Link from "next/link";
import { all } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey } from "@/lib/i18n";
import { decideRefundAction, recordRefundAction } from "@/app/actions/admin";
import { Field, Money, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminRefundsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const requests = all<{
    id: string;
    enrollment_id: string;
    user_id: string;
    amount_cents: number;
    currency: string;
    final_score: number;
    threshold_pct: number;
    status: string;
    requested_at: string;
    decided_at: string | null;
    decision_reason: string | null;
    email: string;
    full_name: string | null;
    title_en: string;
    title_ar: string;
    refund_state: string;
  }>(
    `SELECT r.id, r.enrollment_id, r.user_id, r.amount_cents, r.currency, r.final_score,
            r.threshold_pct, r.status, r.requested_at, r.decided_at, r.decision_reason,
            u.email, p.full_name, c.title_en, c.title_ar, e.refund_state
       FROM refund_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       JOIN challenge_enrollments e ON e.id = r.enrollment_id
       JOIN challenges c ON c.id = e.challenge_id
      ORDER BY r.requested_at DESC`
  );

  const eligible = all<{
    enrollment_id: string;
    user_id: string;
    final_score: number;
    email: string;
    full_name: string | null;
    threshold: number;
  }>(
    `SELECT e.id AS enrollment_id, e.user_id, e.final_score, u.email, p.full_name,
            c.refund_threshold_pct AS threshold
       FROM challenge_enrollments e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       JOIN challenges c ON c.id = e.challenge_id
      WHERE e.status = 'completed' AND e.refund_state = 'eligible'
        AND e.id NOT IN (SELECT enrollment_id FROM refund_requests)`
  );

  const txByRequest = new Map<string, Array<{ id: string; provider: string; amount_cents: number; currency: string; status: string; provider_ref: string | null; created_at: string }>>();
  for (const tx of all<{
    id: string;
    refund_request_id: string;
    provider: string;
    amount_cents: number;
    currency: string;
    status: string;
    provider_ref: string | null;
    created_at: string;
  }>(`SELECT * FROM refund_transactions ORDER BY created_at DESC`)) {
    const list = txByRequest.get(tx.refund_request_id) ?? [];
    list.push(tx);
    txByRequest.set(tx.refund_request_id, list);
  }

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={t("admin.badge")} title={t("admin.refunds.title")} sub={t("admin.refunds.approveHint")} />
      {msg ? <Notice tone="good">{t("common.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{t("common.error")}: {e}</Notice> : null}

      {eligible.length > 0 ? (
        <section className="card">
          <h2 className="h2">{t("admin.overview.eligibleRefunds")}</h2>
          <ul className="mt-3 divide-y divide-line/70 text-xs">
            {eligible.map((row) => (
              <li key={row.enrollment_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <Link href={`/admin/users/${row.user_id}`} className="text-sand hover:text-mint">
                  {row.full_name || row.email}
                </Link>
                <span className="tabular-nums text-mint">
                  {row.final_score}% / {row.threshold}%
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[10px] text-muted">
            {locale === "ar"
              ? "لا يوجد طلب استرداد من هؤلاء المستخدمين بعد."
              : "These users have not submitted a refund request yet."}
          </p>
        </section>
      ) : null}

      {requests.length === 0 ? <Notice tone="info">{t("admin.refunds.noRequests")}</Notice> : null}

      <div className="space-y-3">
        {requests.map((row) => {
          const transactions = txByRequest.get(row.id) ?? [];
          const pending = row.status === "pending_final_review";
          const canRecord = row.status === "approved" || row.status === "refund_processing";
          return (
            <article key={row.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    {pick(locale, row.title_en, row.title_ar)}
                  </p>
                  <Link href={`/admin/users/${row.user_id}`} className="mt-1 block truncate font-semibold text-[var(--color-sand)] hover:text-mint">
                    {row.full_name || row.email}
                  </Link>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {new Date(row.requested_at).toLocaleString(locale)} · {t("common.score")}{" "}
                    <b className={row.final_score >= row.threshold_pct ? "text-mint" : "text-danger"}>
                      {row.final_score}%
                    </b>{" "}
                    / {row.threshold_pct}%
                  </p>
                </div>
                <div className="text-end">
                  <p className="text-lg font-extrabold text-[var(--color-sand)]">
                    <Money cents={row.amount_cents} currency={row.currency} />
                  </p>
                  <StatusBadge status={row.refund_state} label={t(refundStateKey(row.refund_state))} />
                </div>
              </div>

              {row.decision_reason ? (
                <p className="mt-3 rounded-lg border border-line bg-[var(--color-sand)]/[0.03] px-3 py-2 text-[11px] leading-relaxed text-muted">
                  {t("refund.decision")}: {row.decision_reason}
                </p>
              ) : null}

              {pending ? (
                <form action={decideRefundAction} className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="back" value="/admin/refunds" />
                  <div className="min-w-[200px] flex-1">
                    <Field label={t("admin.refunds.decision")}>
                      <input className="input" name="reason" required maxLength={1000} placeholder={t("common.reason")} />
                    </Field>
                  </div>
                  <button type="submit" name="decision" value="approved" className="btn-primary btn-sm">
                    {t("common.approve")}
                  </button>
                  <button type="submit" name="decision" value="rejected" className="btn-danger btn-sm">
                    {t("common.reject")}
                  </button>
                </form>
              ) : null}

              {canRecord ? (
                <form action={recordRefundAction} className="mt-3 space-y-2 border-t border-line pt-3">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="back" value="/admin/refunds" />
                  <p className="text-xs font-semibold text-sand">{t("admin.refunds.recordTx")}</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Field label={t("analysis.provider")}>
                      <input className="input" name="provider" defaultValue="manual" maxLength={60} dir="ltr" />
                    </Field>
                    <Field label={t("admin.payments.ref")}>
                      <input className="input" name="reference" maxLength={120} dir="ltr" />
                    </Field>
                    <Field label={t("common.status")}>
                      <select className="input" name="status" defaultValue="completed">
                        <option value="recorded">{locale === "ar" ? "مسجلة" : "Recorded"}</option>
                        <option value="processing">{locale === "ar" ? "قيد التنفيذ" : "Processing"}</option>
                        <option value="completed">{t("common.completed")}</option>
                      </select>
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[160px] flex-1">
                      <Field label={t("common.notes")}>
                        <input className="input" name="note" maxLength={500} />
                      </Field>
                    </div>
                    <button type="submit" className="btn-ghost btn-sm">
                      {t("common.save")}
                    </button>
                  </div>
                  <p className="text-[10px] leading-relaxed text-muted">{t("admin.refunds.approveHint")}</p>
                </form>
              ) : null}

              {transactions.length > 0 ? (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-[11px] font-semibold text-sand">{t("refund.transactions")}</p>
                  <ul className="mt-2 space-y-1 text-[11px] text-muted">
                    {transactions.map((tx) => (
                      <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {tx.provider} {tx.provider_ref ? `· ${tx.provider_ref}` : ""} ·{" "}
                          {new Date(tx.created_at).toLocaleDateString(locale)}
                        </span>
                        <span className="flex items-center gap-2">
                          <Money cents={tx.amount_cents} currency={tx.currency} />
                          <StatusBadge status={tx.status === "completed" ? "Approved" : "Pending"} label={tx.status} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
