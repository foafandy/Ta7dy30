import Link from "next/link";
import { all, get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey } from "@/lib/i18n";
import { computeSummary } from "@/lib/adherence";
import { getLatestEnrollment } from "@/lib/plans";
import { requestRefundAction } from "@/app/actions/client";
import { Empty, Money, MetricBar, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function RefundPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const enrollment = getLatestEnrollment(user.id);
  if (!enrollment) {
    return (
      <div>
        <PageHeader eyebrow={t("app.name")} title={t("refund.title")} />
        <Empty title={t("dash.noChallenge")} action={t("dash.chooseChallenge")} href="/challenges" />
      </div>
    );
  }

  const challenge = get<{ title_en: string; title_ar: string; refund_threshold_pct: number }>(
    `SELECT title_en, title_ar, refund_threshold_pct FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  const threshold = challenge?.refund_threshold_pct ?? 80;
  const summary = computeSummary(enrollment.id);
  const score = enrollment.final_score ?? summary.score;
  const request = get<{
    id: string;
    status: string;
    amount_cents: number;
    currency: string;
    final_score: number;
    threshold_pct: number;
    requested_at: string;
    decided_at: string | null;
    decision_reason: string | null;
  }>(`SELECT * FROM refund_requests WHERE enrollment_id = ?`, enrollment.id);
  const transactions = request
    ? all<{
        id: string;
        provider: string;
        amount_cents: number;
        currency: string;
        status: string;
        provider_ref: string | null;
        created_at: string;
      }>(`SELECT * FROM refund_transactions WHERE refund_request_id = ? ORDER BY created_at DESC`, request.id)
    : [];
  const payment = get<{ amount_cents: number; currency: string; status: string }>(
    `SELECT amount_cents, currency, status FROM payments WHERE enrollment_id = ? ORDER BY created_at DESC LIMIT 1`,
    enrollment.id
  );

  const closed = enrollment.status === "completed";
  const thresholdMet = score >= threshold;
  const canRequest =
    closed && thresholdMet && enrollment.refund_state === "eligible" && !request;

  const errorMap: Record<string, string> = {
    not_eligible: t("refund.notEligibleBody"),
    challenge_not_closed: t("refund.awaitingClose"),
    not_found: t("common.error"),
  };

  const states = [
    "not_eligible_yet",
    "eligible",
    "pending_final_review",
    "approved",
    "refund_processing",
    "refunded",
    "not_eligible",
  ];
  const currentIndex = states.indexOf(enrollment.refund_state);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={pick(locale, challenge?.title_en, challenge?.title_ar)}
        title={t("refund.title")}
        sub={t("refund.explain")}
        action={
          <StatusBadge
            status={enrollment.refund_state === "not_eligible" ? "Rejected" : "Approved"}
            label={t(refundStateKey(enrollment.refund_state))}
          />
        }
      />
      {msg === "requested" ? <Notice tone="good">{t("refund.requested")}</Notice> : null}
      {e ? <Notice tone="danger">{errorMap[e] ?? t("common.error")}</Notice> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("refund.yourScore")}</h2>
          <div className="mt-3 flex items-end justify-between gap-2">
            <p className="text-3xl font-extrabold text-[var(--color-sand)] tabular-nums">{score}%</p>
            <p className="text-[11px] text-muted">
              {t("refund.threshold")}: {threshold}%
            </p>
          </div>
          <div className="mt-2">
            <MetricBar label={t("dash.commitment")} value={score} detail={`${score}% / ${threshold}%`} />
          </div>
          <dl className="mt-4 space-y-2 border-t border-line pt-3 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("refund.amount")}</dt>
              <dd className="font-semibold text-sand">
                {payment ? <Money cents={payment.amount_cents} currency={payment.currency} /> : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("admin.payments.title")}</dt>
              <dd>
                <StatusBadge status={payment?.status ?? "pending"} label={payment?.status ?? "pending"} />
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("common.status")}</dt>
              <dd className="text-sand">{closed ? t("common.completed") : t("common.active")}</dd>
            </div>
          </dl>

          {!closed ? <Notice tone="info">{t("refund.awaitingClose")}</Notice> : null}
          {closed && !thresholdMet ? <div className="mt-3"><Notice tone="danger">{t("refund.notEligibleBody")}</Notice></div> : null}
          {closed && thresholdMet && !request ? <div className="mt-3"><Notice tone="good">{t("refund.eligibleBody")}</Notice></div> : null}

          {canRequest ? (
            <form action={requestRefundAction} className="mt-4">
              <input type="hidden" name="enrollmentId" value={enrollment.id} />
              <button type="submit" className="btn-primary w-full">
                {t("refund.request")}
              </button>
            </form>
          ) : null}
          {closed ? (
            <Link href="/results" className="btn-ghost btn-sm mt-2">
              {t("admin.refunds.openReport")}
            </Link>
          ) : null}
        </section>

        <section className="card">
          <h2 className="h2">{t("common.status")}</h2>
          <ol className="mt-3 space-y-2">
            {states.map((state, index) => {
              const reached = currentIndex >= index;
              return (
                <li key={state} className="flex items-center gap-2.5 text-xs">
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[9px] font-bold ${
                      reached ? "border-mint/40 bg-mint/15 text-mint" : "border-line text-muted"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className={reached ? "text-sand" : "text-muted"}>{t(refundStateKey(state))}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
            {t("welcome.refund.body")}
          </p>
        </section>
      </div>

      {request ? (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">{t("admin.refunds.openReport")}</h2>
            <StatusBadge status={request.status === "rejected" ? "Rejected" : "Approved"} label={request.status} />
          </div>
          <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("refund.amount")}</dt>
              <dd className="text-sand">
                <Money cents={request.amount_cents} currency={request.currency} />
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("results.finalScore")}</dt>
              <dd className="text-sand tabular-nums">
                {request.final_score}% / {request.threshold_pct}%
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("common.date")}</dt>
              <dd className="text-sand">{new Date(request.requested_at).toLocaleDateString(locale)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">{t("refund.decision")}</dt>
              <dd className="text-sand">{request.decided_at ? new Date(request.decided_at).toLocaleDateString(locale) : "—"}</dd>
            </div>
          </dl>
          {request.decision_reason ? (
            <p className="mt-3 rounded-xl border border-line bg-[var(--color-sand)]/[0.03] px-3 py-2 text-[11px] leading-relaxed text-muted">
              {request.decision_reason}
            </p>
          ) : null}

          {transactions.length > 0 ? (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-[11px] font-semibold text-sand">{t("refund.transactions")}</p>
              <ul className="mt-2 space-y-1.5 text-[11px] text-muted">
                {transactions.map((tx) => (
                  <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {tx.provider}
                      {tx.provider_ref ? ` · ${tx.provider_ref}` : ""}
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
        </section>
      ) : null}
    </div>
  );
}
