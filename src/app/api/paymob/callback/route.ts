import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { audit, get, nowIso, run } from "@/lib/db";
import { activateEnrollment } from "@/lib/plans";

type PaymobTransaction = {
  amount_cents?: number;
  created_at?: string;
  currency?: string;
  error_occured?: boolean;
  has_parent_transaction?: boolean;
  id?: number;
  integration_id?: number;
  is_3d_secure?: boolean;
  is_auth?: boolean;
  is_capture?: boolean;
  is_refunded?: boolean;
  is_standalone_payment?: boolean;
  is_voided?: boolean;
  order?: { id?: number; merchant_order_id?: string };
  owner?: number;
  pending?: boolean;
  source_data?: { pan?: string; sub_type?: string; type?: string };
  success?: boolean;
};

function hmacData(transaction: PaymobTransaction) {
  const source = transaction.source_data ?? {};
  return [
    transaction.amount_cents,
    transaction.created_at,
    transaction.currency,
    transaction.error_occured,
    transaction.has_parent_transaction,
    transaction.id,
    transaction.integration_id,
    transaction.is_3d_secure,
    transaction.is_auth,
    transaction.is_capture,
    transaction.is_refunded,
    transaction.is_standalone_payment,
    transaction.is_voided,
    transaction.order?.id,
    transaction.owner,
    transaction.pending,
    source.pan,
    source.sub_type,
    source.type,
    transaction.success,
  ]
    .map((value) => String(value ?? ""))
    .join("");
}

export async function POST(request: NextRequest) {
  const hmacSecret = process.env.PAYMOB_HMAC_SECRET_TEST;
  if (!hmacSecret) {
    return NextResponse.json({ error: "PAYMOB_HMAC_NOT_CONFIGURED" }, { status: 503 });
  }

  const payload = (await request.json()) as {
    obj?: PaymobTransaction;
    hmac?: string;
  };
  const transaction = payload.obj;
  const receivedHmac = request.nextUrl.searchParams.get("hmac") || payload.hmac;
  if (
    !transaction ||
    !receivedHmac ||
    !/^[a-f0-9]{128}$/i.test(receivedHmac)
  ) {
    return NextResponse.json({ error: "INVALID_CALLBACK" }, { status: 400 });
  }

  const expectedHmac = crypto
    .createHmac("sha512", hmacSecret)
    .update(hmacData(transaction))
    .digest();
  const actualHmac = Buffer.from(receivedHmac, "hex");
  if (!crypto.timingSafeEqual(expectedHmac, actualHmac)) {
    return NextResponse.json({ error: "INVALID_HMAC" }, { status: 403 });
  }

  if (
    transaction.success !== true ||
    transaction.pending !== false ||
    transaction.error_occured === true ||
    transaction.currency !== "EGP" ||
    transaction.integration_id !== Number(process.env.PAYMOB_INTEGRATION_ID_TEST)
  ) {
    return NextResponse.json({ received: true, successful: false });
  }

  const payment = transaction.order?.id
    ? get<{
        id: string;
        user_id: string;
        enrollment_id: string;
        amount_cents: number;
        status: string;
      }>(
        `SELECT id, user_id, enrollment_id, amount_cents, status FROM payments
         WHERE provider = 'paymob' AND provider_ref = ?`,
        String(transaction.order.id)
      )
    : undefined;

  if (
    !payment ||
    payment.status === "paid" ||
    payment.amount_cents !== transaction.amount_cents
  ) {
    return NextResponse.json({ received: true, successful: false });
  }

  run(
    `UPDATE payments SET status = 'paid', paid_at = ?, recorded_by = NULL WHERE id = ?`,
    nowIso(),
    payment.id
  );
  activateEnrollment(payment.enrollment_id, payment.user_id, "paymob");
  audit({
    actorId: payment.user_id,
    actorRole: "paymob",
    action: "payment.confirmed",
    entity: "payments",
    entityId: payment.id,
    meta: { transactionId: transaction.id, provider: "paymob" },
  });

  return NextResponse.json({ received: true, successful: true });
}
