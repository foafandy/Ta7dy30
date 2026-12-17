import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { confirmPaymentAction, failPaymentAction } from "@/app/actions/admin";
import { Field, Money, Notice, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { signedUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const payments = all<{
    id: string;
    user_id: string;
    amount_cents: number;
    currency: string;
    status: string;
    provider: string;
    payment_method: string;
    payment_proof_media_id: string | null;
    provider_ref: string | null;
    created_at: string;
    paid_at: string | null;
    email: string;
    full_name: string | null;
    enrollment_status: string;
  }>(
    `SELECT pay.id, pay.user_id, pay.amount_cents, pay.currency, pay.status, pay.provider, pay.payment_method,
            pay.payment_proof_media_id,
            pay.provider_ref, pay.created_at, pay.paid_at, u.email, p.full_name,
            e.status AS enrollment_status
       FROM payments pay
       JOIN users u ON u.id = pay.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       JOIN challenge_enrollments e ON e.id = pay.enrollment_id
      ORDER BY pay.created_at DESC LIMIT 200`
  );
  const pending = payments.filter((row) => row.status === "pending");
  const revenue = get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents),0) AS total FROM payments WHERE status = 'paid'`
  )?.total ?? 0;
  const refunded = get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents),0) AS total FROM refund_transactions WHERE status = 'completed'`
  )?.total ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={t("admin.badge")} title={t("admin.payments.title")} sub={t("checkout.manualNote")} />
      {msg ? <Notice tone="good">{msg === "confirmed" ? t("admin.payments.markPaid") : t("common.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{t("common.error")}</Notice> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("admin.overview.revenue")} value={<Money cents={revenue} currency="USD" />} tone="good" />
        <Stat label={t("admin.overview.refundsTotal")} value={<Money cents={refunded} currency="USD" />} tone="warn" />
        <Stat label={t("admin.overview.net")} value={<Money cents={revenue - refunded} currency="USD" />} />
        <Stat label={t("admin.overview.activeChallenges")} value={pending.length} tone={pending.length ? "warn" : "default"} />
      </div>

      <section className="card">
        <h2 className="h2">{t("admin.payments.noPending")}</h2>
        {pending.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t("common.noData")}</p>
        ) : (
          <div className="mt-3 space-y-2">
            {pending.map((row) => (
              <div key={row.id} className="rounded-xl border border-line bg-ink/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/admin/users/${row.user_id}`} className="text-sm text-sand hover:text-mint">
                    {row.full_name || row.email}
                  </Link>
                  <span className="flex items-center gap-2 text-sm">
                    <Money cents={row.amount_cents} currency={row.currency} />
                    <StatusBadge status={row.status} label={row.status} />
                  </span>
                </div>
                {row.payment_proof_media_id ? (
                  <a
                    href={signedUrl(row.payment_proof_media_id)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="btn-ghost btn-sm mt-2"
                  >
                    {locale === "ar" ? "مراجعة صورة التحويل" : "Review transfer receipt"}
                  </a>
                ) : row.payment_method === "instapay" || row.payment_method === "western_union" ? (
                  <p className="mt-2 text-xs text-muted">
                    {locale === "ar" ? "لم تُرفع صورة التحويل بعد." : "No transfer receipt uploaded yet."}
                  </p>
                ) : null}
                <form action={confirmPaymentAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="paymentId" value={row.id} />
                  <input type="hidden" name="back" value="/admin/payments" />
                  <div className="min-w-[160px] flex-1">
                    <Field label={t("admin.payments.ref")}>
                      <input className="input" name="reference" maxLength={120} dir="ltr" placeholder="TXN-…" />
                    </Field>
                  </div>
                  <button type="submit" className="btn-primary btn-sm">
                    {t("admin.payments.markPaid")}
                  </button>
                </form>
                <form action={failPaymentAction} className="mt-2">
                  <input type="hidden" name="paymentId" value={row.id} />
                  <input type="hidden" name="back" value="/admin/payments" />
                  <button type="submit" className="btn-ghost btn-sm">
                    {t("admin.payments.markFailed")}
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-[10px] leading-relaxed text-muted">
          {locale === "ar"
            ? "تأكيد الدفع يفعّل التحدي ويحسب أهداف السعرات ويولّد خطة الثلاثين يومًا داخل معاملة واحدة."
            : "Confirming payment activates the challenge, computes macro targets and generates the 30-day plan."}
        </p>
      </section>

      <section className="card overflow-x-auto p-0">
        <table className="w-full min-w-[680px] text-xs">
          <thead className="bg-[var(--color-sand)]/[0.04] text-[10px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.user")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.amount")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("analysis.provider")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.status")}</th>
              <th className="px-3 py-2.5 text-start font-semibold">{t("common.date")}</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((row) => (
              <tr key={row.id} className="table-row">
                <td className="px-3 py-2.5">
                  <Link href={`/admin/users/${row.user_id}`} className="text-sand hover:text-mint">
                    {row.full_name || row.email}
                  </Link>
                </td>
                <td className="px-3 py-2.5 text-sand">
                  <Money cents={row.amount_cents} currency={row.currency} />
                </td>
                <td className="px-3 py-2.5 text-muted" dir="ltr">
                  {row.payment_method === "instapay"
                    ? "InstaPay"
                    : row.payment_method === "western_union"
                      ? "Western Union"
                      : row.payment_method === "visa" && row.provider === "paymob"
                        ? "Visa · Paymob"
                        : row.payment_method === "choose"
                          ? locale === "ar"
                            ? "لم تُحدد بعد"
                            : "Not selected"
                          : row.provider}
                  {row.provider_ref ? ` · ${row.provider_ref}` : ""}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge status={row.status} label={row.status} />
                </td>
                <td className="px-3 py-2.5 text-muted">{new Date(row.created_at).toLocaleDateString(locale)}</td>
              </tr>
            ))}
            {payments.length === 0 ? (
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
