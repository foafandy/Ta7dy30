import "server-only";
import { audit, get, nowIso, run, uid } from "./db";
import { notify } from "./notifications";
import { applyAdjustments, computeSummary, refreshEnrollment } from "./adherence";
import { dayIndexOf, type Enrollment } from "./plans";

export interface PaymentProvider {
  name: string;
  /** Creates a provider-side intent. Returns a reference when supported. */
  createIntent(input: {
    userId: string;
    enrollmentId: string;
    amountCents: number;
    currency: string;
    paymentMethod?: PaymobPaymentMethod;
  }): Promise<{ reference: string | null; status: "pending" | "paid"; redirectUrl?: string }>;
  /** Executes a refund. Providers without an API throw, and it is recorded manually. */
  refund(input: { paymentRef: string | null; amountCents: number }): Promise<{
    reference: string | null;
    status: "processing" | "completed";
  }>;
}

export type PaymobPaymentMethod = "visa";

/**
 * Default provider: payment is collected out-of-band and confirmed by an admin.
 * Swap this implementation for Stripe/Paddle/etc. without touching callers.
 */
class ManualProvider implements PaymentProvider {
  name = "manual";
  async createIntent() {
    return { reference: null, status: "pending" as const };
  }
  async refund(): Promise<{ reference: string | null; status: "processing" | "completed" }> {
    throw new Error("MANUAL_REFUND");
  }
}

class PaymobProvider implements PaymentProvider {
  name = "paymob";

  async createIntent(input: {
    userId: string;
    enrollmentId: string;
    amountCents: number;
    paymentMethod?: PaymobPaymentMethod;
  }) {
    const secretKey = process.env.PAYMOB_SECRET_KEY_TEST;
    const publicKey = process.env.PAYMOB_PUBLIC_KEY_TEST;
    const integrationIdValue = process.env.PAYMOB_INTEGRATION_ID_TEST;
    const integrationId = Number(integrationIdValue);
    if (
      !secretKey ||
      !publicKey ||
      !integrationIdValue ||
      !Number.isInteger(integrationId) ||
      integrationId <= 0 ||
      !process.env.PAYMOB_HMAC_SECRET_TEST
    ) {
      throw new Error("PAYMOB_TEST_NOT_CONFIGURED");
    }

    const user = get<{
      email: string;
      full_name: string | null;
      phone: string | null;
    }>(
      `SELECT u.email, p.full_name, p.phone FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?`,
      input.userId
    );
    if (!user) throw new Error("USER_NOT_FOUND");
    const nameParts = (user.full_name || "Ta7dy30 Customer").trim().split(/\s+/);
    const appUrl = (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");
    const response = await fetch("https://accept.paymob.com/v1/intention/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Token ${secretKey}`,
      },
      body: JSON.stringify({
        amount: input.amountCents,
        currency: "EGP",
        payment_methods: [integrationId],
        items: [
          {
            name: `Ta7dy30 enrollment ${input.enrollmentId}`,
            amount: input.amountCents,
            description: "30-day challenge enrollment",
            quantity: 1,
          },
        ],
        billing_data: {
          apartment: "NA",
          first_name: nameParts[0] || "Customer",
          last_name: nameParts.slice(1).join(" ") || "Ta7dy30",
          street: "NA",
          building: "NA",
          phone_number: user.phone || "+201000000000",
          city: "Cairo",
          country: "EG",
          email: user.email,
          floor: "NA",
          state: "Cairo",
          postal_code: "00000",
        },
        extras: { enrollment_id: input.enrollmentId },
        notification_url: `${appUrl}/api/paymob/callback`,
        redirection_url: `${appUrl}/api/paymob/return?enrollment=${encodeURIComponent(input.enrollmentId)}`,
      }),
    });
    const payload = (await response.json()) as {
      id?: string;
      client_secret?: string;
      intention_order_id?: string | number;
      detail?: string;
      message?: string;
    };
    if (!response.ok || !payload.client_secret) {
      throw new Error(payload.detail || payload.message || `PAYMOB_INTENTION_FAILED_${response.status}`);
    }

    return {
      reference: String(payload.intention_order_id ?? payload.id ?? input.enrollmentId),
      status: "pending" as const,
      redirectUrl: `https://accept.paymob.com/unifiedcheckout/?publicKey=${encodeURIComponent(publicKey)}&clientSecret=${encodeURIComponent(payload.client_secret)}`,
    };
  }

  async refund(): Promise<{ reference: string | null; status: "processing" | "completed" }> {
    throw new Error("PAYMOB_REFUND_MANUAL");
  }
}

class PayTabsProvider implements PaymentProvider {
  name = "paytabs";

  async createIntent(input: {
    userId: string;
    enrollmentId: string;
    amountCents: number;
    currency: string;
  }) {
    const mode = process.env.PAYTABS_MODE === "live" ? "live" : "test";
    const profileId =
      mode === "live"
        ? process.env.PAYTABS_PROFILE_ID_LIVE
        : process.env.PAYTABS_PROFILE_ID_TEST;
    const serverKey =
      mode === "live"
        ? process.env.PAYTABS_SERVER_KEY_LIVE
        : process.env.PAYTABS_SERVER_KEY_TEST;
    if (!profileId || !serverKey) throw new Error("PAYTABS_NOT_CONFIGURED");

    const user = get<{
      email: string;
      full_name: string | null;
      phone: string | null;
    }>(
      `SELECT u.email, p.full_name, p.phone FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?`,
      input.userId
    );
    if (!user) throw new Error("USER_NOT_FOUND");

    const appUrl = (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");
    const publicAppUrl =
      !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(?:\/|$)/i.test(appUrl)
        ? appUrl
        : null;
    const callbacks = publicAppUrl
      ? {
          callback: `${publicAppUrl}/api/paytabs/callback`,
          return: `${publicAppUrl}/api/paytabs/return`,
        }
      : {};
    const response = await fetch("https://secure-egypt.paytabs.com/payment/request", {
      method: "POST",
      body: JSON.stringify({
        profile_id: profileId,
        tran_type: "sale",
        tran_class: "ecom",
        cart_id: input.enrollmentId,
        cart_currency: "EGP",
        cart_amount: (input.amountCents / 100).toFixed(2),
        cart_description: `Ta7dy30 enrollment ${input.enrollmentId}`,
        paypage_lang: "ar",
        framed: true,
        framed_message_target: "*",
        customer_details: {
          name: user.full_name || "Ta7dy30 customer",
          email: user.email,
          phone: user.phone || "+200000000000",
          street1: "Not provided",
          city: "Cairo",
          state: "Cairo",
          country: "EG",
          zip: "00000",
          ip: "127.0.0.1",
        },
        ...callbacks,
      }),
      headers: {
        "Content-Type": "application/json",
        authorization: serverKey,
      },
    });

    const payload = (await response.json()) as {
      redirect_url?: string;
      tran_ref?: string;
      message?: string;
    };
    if (!response.ok || !payload.redirect_url) {
      throw new Error(payload.message || "PAYTABS_REQUEST_FAILED");
    }
    return {
      reference: payload.tran_ref || input.enrollmentId,
      status: "pending" as const,
      redirectUrl: payload.redirect_url,
    };
  }

  async refund(): Promise<{ reference: string | null; status: "processing" | "completed" }> {
    throw new Error("PAYTABS_REFUND_MANUAL");
  }
}

export function paymentProvider(): PaymentProvider {
  if (process.env.PAYMENTS_PROVIDER === "paymob") return new PaymobProvider();
  if (process.env.PAYMENTS_PROVIDER === "paytabs") {
    const configured =
      process.env.PAYTABS_MODE === "live"
        ? process.env.PAYTABS_PROFILE_ID_LIVE && process.env.PAYTABS_SERVER_KEY_LIVE
        : process.env.PAYTABS_PROFILE_ID_TEST && process.env.PAYTABS_SERVER_KEY_TEST;
    return configured ? new PayTabsProvider() : new ManualProvider();
  }
  return new ManualProvider();
}

export function paymentProviderIsConfigured() {
  if (process.env.PAYMENTS_PROVIDER === "paymob") {
    return Boolean(
      process.env.PAYMOB_SECRET_KEY_TEST &&
        process.env.PAYMOB_PUBLIC_KEY_TEST &&
        process.env.PAYMOB_INTEGRATION_ID_TEST &&
        Number.isInteger(Number(process.env.PAYMOB_INTEGRATION_ID_TEST)) &&
        Number(process.env.PAYMOB_INTEGRATION_ID_TEST) > 0 &&
        process.env.PAYMOB_HMAC_SECRET_TEST
    );
  }
  if (process.env.PAYMENTS_PROVIDER === "paytabs") {
    return Boolean(
      process.env.PAYTABS_MODE === "live"
        ? process.env.PAYTABS_PROFILE_ID_LIVE && process.env.PAYTABS_SERVER_KEY_LIVE
        : process.env.PAYTABS_PROFILE_ID_TEST && process.env.PAYTABS_SERVER_KEY_TEST
    );
  }
  return true;
}

export function createPendingPayment(enrollment: Enrollment) {
  const challenge = get<{ price_cents: number; currency: string }>(
    `SELECT price_cents, currency FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  if (!challenge) throw new Error("CHALLENGE_NOT_FOUND");
  const existing = get<{ id: string }>(
    `SELECT id FROM payments WHERE enrollment_id = ?`,
    enrollment.id
  );
  if (existing) return existing.id;

  const id = uid("pay");
  run(
    `INSERT INTO payments (id, user_id, enrollment_id, provider, payment_method, amount_cents, currency,
       status, created_at) VALUES (?, ?, ?, 'manual', 'choose', ?, ?, 'pending', ?)`,
    id,
    enrollment.user_id,
    enrollment.id,
    challenge.price_cents,
    challenge.currency,
    nowIso()
  );
  audit({
    actorId: enrollment.user_id,
    actorRole: "client",
    action: "payment.methods_shown",
    entity: "payments",
    entityId: id,
    meta: { amountCents: challenge.price_cents },
  });
  return id;
}

export async function createPaymentIntent(
  enrollment: Enrollment,
  paymentMethod: PaymobPaymentMethod = "visa"
) {
  const challenge = get<{ price_cents: number; currency: string }>(
    `SELECT price_cents, currency FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  if (!challenge) throw new Error("CHALLENGE_NOT_FOUND");
  const existing = get<{
    id: string;
    provider: string;
    provider_ref: string | null;
    payment_url: string | null;
    payment_method: string;
    status: string;
    amount_cents: number;
    user_id: string;
  }>(
    `SELECT id, provider, provider_ref, payment_url, payment_method, status, amount_cents, user_id FROM payments WHERE enrollment_id = ?`,
    enrollment.id
  );
  const provider = paymentProvider();
  if (existing) {
    if (
      provider.name !== "manual" &&
      existing.status === "pending" &&
      (existing.provider !== provider.name ||
        !existing.payment_url ||
        existing.payment_method !== paymentMethod)
    ) {
      const intent = await provider.createIntent({
        userId: existing.user_id,
        enrollmentId: enrollment.id,
        amountCents: existing.amount_cents,
        currency: "EGP",
        paymentMethod,
      });
      run(
        `UPDATE payments SET provider = ?, provider_ref = ?, payment_url = ?, currency = 'EGP',
           payment_method = ? WHERE id = ?`,
        provider.name,
        intent.reference,
        intent.redirectUrl ?? null,
        paymentMethod,
        existing.id
      );
      return { id: existing.id, redirectUrl: intent.redirectUrl };
    }
    return { id: existing.id, redirectUrl: existing.payment_url ?? undefined };
  }
  const intent = await provider.createIntent({
    userId: enrollment.user_id,
    enrollmentId: enrollment.id,
    amountCents: challenge.price_cents,
    currency: provider.name === "paytabs" ? "EGP" : challenge.currency,
    paymentMethod,
  });
  const id = uid("pay");
  run(
    `INSERT INTO payments (id, user_id, enrollment_id, provider, provider_ref, payment_url, payment_method,
       amount_cents, currency, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    enrollment.user_id,
    enrollment.id,
    provider.name,
    intent.reference,
    intent.redirectUrl ?? null,
    paymentMethod,
    challenge.price_cents,
    provider.name === "paytabs" ? "EGP" : challenge.currency,
    intent.status,
    nowIso()
  );
  run(
    `UPDATE challenge_enrollments SET status = 'awaiting_payment', updated_at = ? WHERE id = ?`,
    nowIso(),
    enrollment.id
  );
  audit({
    actorId: enrollment.user_id,
    actorRole: "client",
    action: "payment.intent_created",
    entity: "payments",
    entityId: id,
    meta: { amountCents: challenge.price_cents, provider: provider.name },
  });
  return { id, redirectUrl: intent.redirectUrl };
}

export function markPaymentPaid(adminId: string, paymentId: string, reference: string | null) {
  const payment = get<{
    id: string;
    user_id: string;
    enrollment_id: string;
    amount_cents: number;
    status: string;
  }>(`SELECT id, user_id, enrollment_id, amount_cents, status FROM payments WHERE id = ?`, paymentId);
  if (!payment) throw new Error("NOT_FOUND");
  if (payment.status === "paid") return;
  const now = nowIso();
  run(
    `UPDATE payments SET status = 'paid', paid_at = ?, recorded_by = ?,
       provider_ref = COALESCE(?, provider_ref) WHERE id = ?`,
    now,
    adminId,
    reference,
    paymentId
  );
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: "payment.confirmed",
    entity: "payments",
    entityId: paymentId,
    meta: { amountCents: payment.amount_cents },
  });
  notify(payment.user_id, {
    type: "payment_confirmed",
    en: { title: "Payment confirmed", body: "Your challenge is active. Day 1 starts now." },
    ar: { title: "تم تأكيد الدفع", body: "تحديك أصبح نشطًا. يبدأ اليوم الأول الآن." },
    link: "/dashboard",
    dedupeKey: `paid:${paymentId}`,
  });
}

export function markPaymentFailed(adminId: string, paymentId: string) {
  run(
    `UPDATE payments SET status = 'failed', recorded_by = ? WHERE id = ?`,
    adminId,
    paymentId
  );
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: "payment.failed",
    entity: "payments",
    entityId: paymentId,
  });
}

/* -------------------------------------------------------------------------- */
/* Closing a challenge & refunds                                             */
/* -------------------------------------------------------------------------- */

export function closeEnrollment(adminId: string, enrollmentId: string) {
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (!enrollment) throw new Error("NOT_FOUND");
  if (enrollment.status === "completed") return enrollment.final_score ?? 0;
  const challenge = get<{ refund_threshold_pct: number; price_cents: number; currency: string }>(
    `SELECT refund_threshold_pct, price_cents, currency FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  const summary = computeSummary(enrollmentId);
  const finalScore = applyAdjustments(enrollmentId, summary.score);
  const eligible = finalScore >= (challenge?.refund_threshold_pct ?? 80);
  const now = nowIso();
  run(
    `UPDATE daily_tasks SET status = CASE WHEN status IN ('Pending','Submitted') THEN 'Rejected' ELSE status END,
       updated_at = ? WHERE enrollment_id = ? AND status IN ('Pending','Submitted')`,
    now,
    enrollmentId
  );
  run(
    `UPDATE challenge_enrollments SET status = 'completed', final_score = ?, refund_state = ?,
       closed_at = ?, updated_at = ? WHERE id = ?`,
    finalScore,
    eligible ? "eligible" : "not_eligible",
    now,
    now,
    enrollmentId
  );
  refreshEnrollment(enrollmentId);
  run(
    `UPDATE adherence_records SET locked = 1 WHERE enrollment_id = ?`,
    enrollmentId
  );
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: "enrollment.closed",
    entity: "challenge_enrollments",
    entityId: enrollmentId,
    meta: { finalScore, eligible, weights: summary.weights },
  });
  notify(enrollment.user_id, {
    type: "challenge_result",
    en: {
      title: eligible ? "Challenge complete — refund eligible" : "Challenge complete",
      body: `Final commitment score: ${finalScore}%.`,
    },
    ar: {
      title: eligible ? "اكتمل التحدي — مؤهل للاسترداد" : "اكتمل التحدي",
      body: `درجة الالتزام النهائية: ${finalScore}%.`,
    },
    link: "/results",
    dedupeKey: `closed:${enrollmentId}`,
  });
  return finalScore;
}

export function requestRefund(userId: string, enrollmentId: string) {
  const enrollment = get<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE id = ? AND user_id = ?`,
    enrollmentId,
    userId
  );
  if (!enrollment) throw new Error("NOT_FOUND");
  if (enrollment.status !== "completed" || enrollment.final_score === null) {
    throw new Error("CHALLENGE_NOT_CLOSED");
  }
  const challenge = get<{ refund_threshold_pct: number; price_cents: number; currency: string }>(
    `SELECT refund_threshold_pct, price_cents, currency FROM challenges WHERE id = ?`,
    enrollment.challenge_id
  );
  const threshold = challenge?.refund_threshold_pct ?? 80;
  if (enrollment.final_score < threshold) throw new Error("NOT_ELIGIBLE");
  if (enrollment.refund_state !== "eligible") throw new Error("NOT_ELIGIBLE");

  const payment = get<{ id: string; amount_cents: number; currency: string }>(
    `SELECT id, amount_cents, currency FROM payments WHERE enrollment_id = ? AND status = 'paid'`,
    enrollmentId
  );
  const now = nowIso();
  run(
    `INSERT INTO refund_requests (id, enrollment_id, user_id, amount_cents, currency, final_score,
       threshold_pct, status, requested_at)
     VALUES (?,?,?,?,?,?,?,'pending_final_review',?)`,
    uid("rr"),
    enrollmentId,
    userId,
    payment?.amount_cents ?? challenge?.price_cents ?? 0,
    payment?.currency ?? challenge?.currency ?? "USD",
    enrollment.final_score,
    threshold,
    now
  );
  run(
    `UPDATE challenge_enrollments SET refund_state = 'pending_final_review', updated_at = ? WHERE id = ?`,
    now,
    enrollmentId
  );
  audit({
    actorId: userId,
    actorRole: "client",
    action: "refund.requested",
    entity: "challenge_enrollments",
    entityId: enrollmentId,
    meta: { finalScore: enrollment.final_score, threshold },
  });
  notify(userId, {
    type: "refund_requested",
    en: { title: "Refund request received", body: "The team will review your final report." },
    ar: { title: "تم استلام طلب الاسترداد", body: "ستراجع الإدارة تقريرك النهائي." },
    link: "/refund",
    dedupeKey: `refund-req:${enrollmentId}`,
  });
}

export function decideRefund(
  adminId: string,
  requestId: string,
  decision: "approved" | "rejected",
  reason: string
) {
  const request = get<{
    id: string;
    enrollment_id: string;
    user_id: string;
    status: string;
    amount_cents: number;
  }>(`SELECT id, enrollment_id, user_id, status, amount_cents FROM refund_requests WHERE id = ?`, requestId);
  if (!request) throw new Error("NOT_FOUND");
  if (request.status === "refunded" || request.status === "refund_processing") {
    throw new Error("ALREADY_DECIDED");
  }
  if (!reason.trim()) throw new Error("REASON_REQUIRED");
  const now = nowIso();
  run(
    `UPDATE refund_requests SET status = ?, decided_at = ?, decided_by = ?, decision_reason = ?
      WHERE id = ?`,
    decision,
    now,
    adminId,
    reason.trim().slice(0, 1000),
    requestId
  );
  run(
    `UPDATE challenge_enrollments SET refund_state = ?, updated_at = ? WHERE id = ?`,
    decision === "approved" ? "approved" : "not_eligible",
    now,
    request.enrollment_id
  );
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: `refund.${decision}`,
    entity: "refund_requests",
    entityId: requestId,
    meta: { reason },
  });
  notify(request.user_id, {
    type: "refund_decision",
    en: {
      title: decision === "approved" ? "Refund approved" : "Refund not approved",
      body: reason,
    },
    ar: {
      title: decision === "approved" ? "تم اعتماد الاسترداد" : "لم يُعتمد الاسترداد",
      body: reason,
    },
    link: "/refund",
    dedupeKey: `refund-decision:${requestId}`,
  });
}

export function recordRefundTransaction(
  adminId: string,
  requestId: string,
  input: { providerName: string; reference: string | null; status: "recorded" | "processing" | "completed"; note: string | null }
) {
  const request = get<{
    id: string;
    enrollment_id: string;
    user_id: string;
    status: string;
    amount_cents: number;
    currency: string;
  }>(
    `SELECT id, enrollment_id, user_id, status, amount_cents, currency FROM refund_requests WHERE id = ?`,
    requestId
  );
  if (!request) throw new Error("NOT_FOUND");
  if (request.status !== "approved" && request.status !== "refund_processing" && request.status !== "refunded") {
    throw new Error("NOT_APPROVED");
  }
  const id = uid("rtx");
  const now = nowIso();
  run(
    `INSERT INTO refund_transactions (id, refund_request_id, provider, provider_ref, amount_cents,
       currency, status, note, executed_at, recorded_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    requestId,
    input.providerName,
    input.reference,
    request.amount_cents,
    request.currency,
    input.status,
    input.note,
    input.status === "completed" ? now : null,
    adminId,
    now
  );
  const requestStatus = input.status === "completed" ? "refunded" : "refund_processing";
  run(`UPDATE refund_requests SET status = ? WHERE id = ?`, requestStatus, requestId);
  run(
    `UPDATE challenge_enrollments SET refund_state = ?, updated_at = ? WHERE id = ?`,
    requestStatus === "refunded" ? "refunded" : "refund_processing",
    now,
    request.enrollment_id
  );
  if (input.status === "completed") {
    run(
      `UPDATE payments SET status = 'refunded' WHERE enrollment_id = ? AND status = 'paid'`,
      request.enrollment_id
    );
  }
  audit({
    actorId: adminId,
    actorRole: "admin",
    action: "refund.transaction_recorded",
    entity: "refund_requests",
    entityId: requestId,
    meta: { provider: input.providerName, amount: request.amount_cents, status: input.status },
  });
  notify(request.user_id, {
    type: "refund_progress",
    en: {
      title: input.status === "completed" ? "Refund completed" : "Refund in progress",
      body: `Amount: ${(request.amount_cents / 100).toFixed(2)} ${request.currency}`,
    },
    ar: {
      title: input.status === "completed" ? "تم تنفيذ الاسترداد" : "الاسترداد قيد التنفيذ",
      body: `المبلغ: ${(request.amount_cents / 100).toFixed(2)} ${request.currency}`,
    },
    link: "/refund",
    dedupeKey: `refund-tx:${id}:${input.status}`,
  });
}

export function enrollmentProgress(enrollment: Enrollment) {
  const currentDay = dayIndexOf(enrollment);
  return {
    currentDay,
    remaining: Math.max(0, enrollment.duration_days - currentDay),
  };
}
