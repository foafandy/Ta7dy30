import { NextRequest, NextResponse } from "next/server";
import { audit, get, nowIso, run } from "@/lib/db";
import { activateEnrollment } from "@/lib/plans";

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "";
  let data: Record<string, unknown>;

  if (contentType.includes("application/json")) {
    data = (await request.json()) as Record<string, unknown>;
  } else {
    const form = await request.formData();
    data = Object.fromEntries(form.entries());
  }

  const paymentResult = data.payment_result as
    | { response_status?: string; status?: string }
    | undefined;
  const successful =
    data.tran_status === "A" ||
    paymentResult?.response_status === "A" ||
    paymentResult?.status === "A";
  const enrollmentId =
    typeof data.cart_id === "string"
      ? data.cart_id
      : typeof data.cartId === "string"
        ? data.cartId
        : null;
  const tranRef =
    typeof data.tran_ref === "string"
      ? data.tran_ref
      : typeof data.transaction_reference === "string"
        ? data.transaction_reference
        : null;

  if (!successful || !enrollmentId) {
    return NextResponse.json({ received: true, successful: false });
  }

  const payment = get<{
    id: string;
    status: string;
  }>(`SELECT id, status FROM payments WHERE enrollment_id = ? ORDER BY created_at DESC LIMIT 1`, enrollmentId);
  if (!payment || payment.status === "paid") {
    return NextResponse.json({ received: true, successful: true });
  }

  run(
    `UPDATE payments SET status = 'paid', paid_at = ?, provider_ref = COALESCE(?, provider_ref),
       recorded_by = NULL WHERE id = ?`,
    nowIso(),
    tranRef,
    payment.id
  );
  const enrollment = get<{ user_id: string }>(
    `SELECT user_id FROM challenge_enrollments WHERE id = ?`,
    enrollmentId
  );
  if (enrollment) {
    activateEnrollment(enrollmentId, enrollment.user_id, "paytabs");
  }
  audit({
    actorId: enrollment?.user_id ?? null,
    actorRole: "paytabs",
    action: "payment.confirmed",
    entity: "payments",
    entityId: payment.id,
    meta: { tranRef, provider: "paytabs" },
  });

  return NextResponse.json({ received: true, successful: true });
}
