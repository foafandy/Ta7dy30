import Link from "next/link";
import { redirect } from "next/navigation";
import { get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { IconArrow, IconShield } from "@/components/icons";
import { Money, Notice, PageHeader, StatusBadge } from "@/components/ui";
import {
  selectCheckoutPaymentAction,
  uploadPaymentProofAction,
} from "@/app/actions/client";
import { paymentProviderIsConfigured } from "@/lib/payments";
import { signedUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

function PaymentProofForm({
  enrollmentId,
  hasProof,
  locale,
}: {
  enrollmentId: string;
  hasProof: boolean;
  locale: string;
}) {
  return (
    <form action={uploadPaymentProofAction} className="mt-4 rounded-xl border border-line bg-[var(--color-panel)] p-4">
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <label className="label" htmlFor="payment-proof">
        {locale === "ar" ? "صورة إيصال التحويل" : "Transfer receipt image"}
      </label>
      <input
        id="payment-proof"
        className="input"
        type="file"
        name="proof"
        accept="image/*"
        required={!hasProof}
      />
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        {locale === "ar"
          ? "صورة JPG أو PNG أو HEIC، بحد أقصى 12 ميجابايت."
          : "JPG, PNG, or HEIC image, up to 12 MB."}
      </p>
      <button type="submit" className="btn-primary mt-3 w-full justify-center">
        {hasProof
          ? locale === "ar"
            ? "تحديث صورة التحويل"
            : "Replace receipt image"
          : locale === "ar"
            ? "إرسال صورة التحويل"
            : "Submit transfer receipt"}
      </button>
    </form>
  );
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ enrollment?: string; e?: string; msg?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { enrollment: enrollmentId, e: checkoutError, msg } = await searchParams;

  const enrollment = enrollmentId
    ? get<{
        id: string;
        status: string;
        duration_days: number;
        challenge_id: string;
        level_id: string;
      }>(
        `SELECT id, status, duration_days, challenge_id, level_id FROM challenge_enrollments
          WHERE id = ? AND user_id = ?`,
        enrollmentId,
        user.id
      )
    : undefined;
  if (!enrollment) redirect("/challenges");
  if (enrollment.status === "active" || enrollment.status === "completed") redirect("/dashboard");

  const challenge = get<{
    title_en: string;
    title_ar: string;
    price_cents: number;
    currency: string;
    refund_threshold_pct: number;
  }>(
    `SELECT c.title_en, c.title_ar, c.price_cents, c.currency, c.refund_threshold_pct
       FROM challenges c WHERE c.id = ?`,
    enrollment.challenge_id
  );
  const level = get<{ name_en: string; name_ar: string; weekly_training_days: number }>(
    `SELECT name_en, name_ar, weekly_training_days FROM fitness_levels WHERE id = ?`,
    enrollment.level_id
  );
  const payment = get<{
    id: string;
    provider: string;
    status: string;
    payment_method: string;
    payment_proof_media_id: string | null;
    amount_cents: number;
    currency: string;
    payment_url: string | null;
  }>(
    `SELECT id, provider, status, payment_method, payment_proof_media_id,
            amount_cents, currency, payment_url
       FROM payments WHERE enrollment_id = ? AND user_id = ?
       ORDER BY created_at DESC LIMIT 1`,
    enrollment.id,
    user.id
  );
  const visaPaymentReady =
    process.env.PAYMENTS_PROVIDER === "paymob" && paymentProviderIsConfigured();
  const instaPayPhone = process.env.INSTAPAY_RECIPIENT_PHONE?.trim() ?? "";
  const westernUnionRecipient = "Egybt";
  const usdToEgpRate = Number(process.env.WESTERN_UNION_USD_EGP_RATE ?? "50");
  const usdToEgpRateIsValid = Number.isFinite(usdToEgpRate) && usdToEgpRate > 0;
  const westernUnionUsdCents = payment
    ? payment.currency === "USD"
      ? payment.amount_cents
      : payment.currency === "EGP" && usdToEgpRateIsValid
        ? Math.round(payment.amount_cents / usdToEgpRate)
        : null
    : null;
  const instaPayReady = Boolean(instaPayPhone);
  const manualPayment =
    payment?.payment_method === "instapay"
      ? {
          name: "InstaPay",
          recipientLabel: locale === "ar" ? "رقم التحويل" : "Transfer number",
          recipient: instaPayPhone,
        }
      : payment?.payment_method === "western_union"
        ? {
            name: "Western Union",
            recipientLabel: locale === "ar" ? "اسم المستلم" : "Recipient name",
            recipient: westernUnionRecipient,
          }
        : null;
  const selectedPaymentMethod = payment?.payment_method ?? "choose";

  const errorMessage =
    checkoutError === "payment_setup"
      ? locale === "ar"
        ? "الدفع بالفيزا غير متاح حاليًا. يمكنك اختيار InstaPay أو Western Union."
        : "Visa checkout is not configured. You can choose InstaPay or Western Union."
      : checkoutError === "manual_payment_not_configured"
        ? locale === "ar"
          ? "بيانات التحويل غير مكتملة. حاول مرة أخرى لاحقًا."
          : "Transfer details are not configured. Please try again later."
        : checkoutError === "proof_required"
          ? locale === "ar"
            ? "ارفع صورة إيصال التحويل أولًا."
            : "Upload a transfer receipt image first."
          : checkoutError === "proof_image_only"
            ? locale === "ar"
              ? "ارفع صورة بصيغة مدعومة."
              : "Upload a supported image format."
            : checkoutError === "proof_too_large"
              ? locale === "ar"
                ? "حجم الصورة أكبر من 12 ميجابايت."
                : "The image must be no larger than 12 MB."
              : checkoutError
                ? locale === "ar"
                  ? "تعذر تنفيذ الطلب. حاول مرة أخرى."
                  : "The request could not be completed. Please try again."
                : null;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow={t("app.name")} title={t("checkout.title")} sub={t("welcome.refund.body")} />

      <div className="card">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{t("checkout.summary")}</p>
            <h2 className="mt-2 text-xl font-extrabold text-[var(--color-sand)]">
              {challenge ? pick(locale, challenge.title_en, challenge.title_ar) : "—"}
            </h2>
            <p className="mt-1 text-xs text-muted">
              {level ? pick(locale, level.name_en, level.name_ar) : ""} ·{" "}
              {t("challenges.days", { n: enrollment.duration_days })}
            </p>
          </div>
          <StatusBadge status={enrollment.status} label={t("common.pending")} />
        </div>

        <dl className="mt-5 space-y-3 border-t border-line pt-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t("common.price")}</dt>
            <dd className="font-semibold text-[var(--color-sand)]">
              {payment ? <Money cents={payment.amount_cents} currency={payment.currency} /> : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t("challenges.refundAt", { n: challenge?.refund_threshold_pct ?? 80 })}</dt>
            <dd className="text-mint">{t("welcome.refund.title")}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t("checkout.method")}</dt>
            <dd className="text-sand">
              {selectedPaymentMethod === "visa"
                ? "Visa · Paymob"
                : selectedPaymentMethod === "instapay"
                  ? "InstaPay"
                  : selectedPaymentMethod === "western_union"
                    ? "Western Union"
                    : locale === "ar"
                      ? "اختر طريقة الدفع"
                      : "Choose a method"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t("common.status")}</dt>
            <dd>
              <StatusBadge status={payment?.status ?? "pending"} label={t("common.pending")} />
            </dd>
          </div>
        </dl>

        {checkoutError && errorMessage ? (
          <div className="mt-5">
            <Notice tone="danger">{errorMessage}</Notice>
          </div>
        ) : null}
        {msg === "proof_received" ? (
          <div className="mt-5">
            <Notice tone="good">
              {locale === "ar"
                ? "جاري التأكد من حالة الدفع. سيبدأ التحدي بعد مراجعة الإدارة."
                : "Payment is being verified. Your challenge starts after the team reviews it."}
            </Notice>
          </div>
        ) : null}

        {payment?.status === "pending" ? (
          <section className="mt-5">
            <p className="eyebrow">{locale === "ar" ? "اختار طريقة الدفع" : "Choose a payment method"}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <form action={selectCheckoutPaymentAction}>
                <input type="hidden" name="enrollmentId" value={enrollment.id} />
                <input type="hidden" name="paymentMethod" value="visa" />
                <button
                  type="submit"
                  disabled={!visaPaymentReady}
                  aria-pressed={selectedPaymentMethod === "visa"}
                  className={`w-full rounded-2xl border px-4 py-4 text-start transition ${
                    selectedPaymentMethod === "visa"
                      ? "border-mint bg-[var(--color-mint)]/5"
                      : "border-line bg-[var(--color-panel)] hover:border-[var(--color-mint)]/40"
                  } disabled:cursor-not-allowed disabled:opacity-55`}
                >
                  <span className="block text-sm font-bold text-sand">Visa</span>
                  <span className="mt-1 block text-xs text-muted">
                    {visaPaymentReady
                      ? locale === "ar"
                        ? "الدفع الآمن عبر Paymob"
                        : "Secure checkout via Paymob"
                      : locale === "ar"
                        ? "غير متاح حاليًا"
                        : "Currently unavailable"}
                  </span>
                </button>
              </form>
              <form action={selectCheckoutPaymentAction}>
                <input type="hidden" name="enrollmentId" value={enrollment.id} />
                <input type="hidden" name="paymentMethod" value="instapay" />
                <button
                  type="submit"
                  disabled={!instaPayReady}
                  aria-pressed={selectedPaymentMethod === "instapay"}
                  className={`w-full rounded-2xl border px-4 py-4 text-start transition ${
                    selectedPaymentMethod === "instapay"
                      ? "border-mint bg-[var(--color-mint)]/5"
                      : "border-line bg-[var(--color-panel)] hover:border-[var(--color-mint)]/40"
                  } disabled:cursor-not-allowed disabled:opacity-55`}
                >
                  <span className="block text-sm font-bold text-sand">InstaPay</span>
                  <span className="mt-1 block text-xs text-muted">
                    {instaPayReady
                      ? locale === "ar"
                        ? "تحويل مع رفع صورة الإيصال"
                        : "Transfer and upload a receipt"
                      : locale === "ar"
                        ? "غير متاح حاليًا"
                        : "Currently unavailable"}
                  </span>
                </button>
              </form>
              <form action={selectCheckoutPaymentAction}>
                <input type="hidden" name="enrollmentId" value={enrollment.id} />
                <input type="hidden" name="paymentMethod" value="western_union" />
                <button
                  type="submit"
                  aria-pressed={selectedPaymentMethod === "western_union"}
                  className={`w-full rounded-2xl border px-4 py-4 text-start transition ${
                    selectedPaymentMethod === "western_union"
                      ? "border-mint bg-[var(--color-mint)]/5"
                      : "border-line bg-[var(--color-panel)] hover:border-[var(--color-mint)]/40"
                  }`}
                >
                  <span className="block text-sm font-bold text-sand">Western Union</span>
                  <span className="mt-1 block text-xs text-muted">
                    {locale === "ar"
                      ? "تحويل مع رفع صورة الإيصال"
                      : "Transfer and upload a receipt"}
                  </span>
                </button>
              </form>
            </div>
          </section>
        ) : null}

        {selectedPaymentMethod === "visa" && payment?.payment_url ? (
          <section className="mt-5 rounded-2xl border border-line bg-[var(--color-panel-2)] p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <IconShield width={20} height={20} className="mt-1 shrink-0 text-mint" />
              <div>
                <h3 className="font-bold text-sand">{locale === "ar" ? "دفع آمن عبر Paymob" : "Secure Paymob checkout"}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {locale === "ar"
                    ? "ستنتقل إلى صفحة Paymob لإدخال بيانات البطاقة بأمان."
                    : "Continue to Paymob to enter your card details securely."}
                </p>
              </div>
            </div>
            <a href={payment.payment_url} className="btn-primary mt-4 w-full justify-center">
              {locale === "ar" ? "متابعة الدفع بالفيزا" : "Continue with Visa"}
              <IconArrow width={16} height={16} />
            </a>
          </section>
        ) : null}

        {manualPayment ? (
          <section className="mt-5 rounded-2xl border border-line bg-[var(--color-panel-2)] p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <IconShield width={20} height={20} className="mt-1 shrink-0 text-mint" />
              <div>
                <p className="eyebrow">{manualPayment.name}</p>
                <h3 className="mt-1 text-base font-bold text-sand">
                  {locale === "ar" ? "بيانات التحويل" : "Transfer details"}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {locale === "ar"
                    ? "حوّل قيمة الاشتراك، ثم ارفع صورة الإيصال. سيظل الطلب قيد المراجعة حتى تأكيد الإدارة."
                    : "Transfer the enrollment amount and upload the receipt. The request remains under review until confirmed."}
                </p>
              </div>
            </div>
            <dl className="mt-4 grid gap-3 rounded-xl border border-line bg-[var(--color-panel)] p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted">{manualPayment.recipientLabel}</dt>
                <dd className="mt-1 font-semibold text-sand" dir="ltr">{manualPayment.recipient}</dd>
              </div>
              {payment ? (
                <div>
                  <dt className="text-xs text-muted">
                    {manualPayment.name === "Western Union"
                      ? locale === "ar"
                        ? "المبلغ بما يعادل الدولار"
                        : "USD equivalent"
                      : locale === "ar"
                        ? "المبلغ المطلوب"
                        : "Amount due"}
                  </dt>
                  <dd className="mt-1 font-semibold text-sand">
                    {manualPayment.name === "Western Union" ? (
                      westernUnionUsdCents === null ? (
                        locale === "ar"
                          ? "تعذر حساب المعادل بالدولار لهذه العملة."
                          : "Could not calculate the USD equivalent for this currency."
                      ) : (
                        <>
                          <Money cents={westernUnionUsdCents} currency="USD" />
                          {payment.currency === "EGP" ? (
                            <span className="mt-1 block text-[10px] font-normal text-muted">
                              {locale === "ar"
                                ? `على أساس 1 دولار = ${usdToEgpRate} جنيه`
                                : `Based on 1 USD = ${usdToEgpRate} EGP`}
                            </span>
                          ) : null}
                        </>
                      )
                    ) : (
                      <Money cents={payment.amount_cents} currency={payment.currency} />
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
            {payment?.payment_proof_media_id ? (
              <a
                href={signedUrl(payment.payment_proof_media_id)}
                target="_blank"
                rel="noreferrer noopener"
                className="btn-ghost btn-sm mt-4"
              >
                {locale === "ar" ? "عرض صورة الإيصال المرفوعة" : "View submitted receipt"}
              </a>
            ) : null}
            {payment?.payment_proof_media_id ? (
              <p className="mt-3 text-sm font-semibold text-mint">
                {locale === "ar" ? "جاري التأكد من حالة الدفع." : "Payment status is being verified."}
              </p>
            ) : null}
            <PaymentProofForm
              enrollmentId={enrollment.id}
              hasProof={Boolean(payment?.payment_proof_media_id)}
              locale={locale}
            />
          </section>
        ) : null}

        {selectedPaymentMethod === "choose" ? (
          <div className="mt-5">
            <Notice tone="info">
              {locale === "ar" ? "اختار طريقة الدفع للمتابعة." : "Choose a payment method to continue."}
            </Notice>
          </div>
        ) : null}

        <div className="mt-4 rounded-xl border border-line bg-[var(--color-sand)]/[0.03] px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-sand">
            <IconShield width={15} height={15} className="text-mint" />
            {t("checkout.pending")}
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            {manualPayment && payment?.payment_proof_media_id
              ? locale === "ar"
                ? "تم استلام صورة التحويل. جاري التأكد من حالة الدفع."
                : "The receipt was received. Payment is being verified."
              : t("checkout.pendingBody")}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Link href="/dashboard" className="btn-primary">
            {t("common.dashboard")}
            <IconArrow width={16} height={16} />
          </Link>
          <Link href="/challenges" className="btn-ghost btn-sm">
            {t("common.back")}
          </Link>
        </div>
      </div>
    </div>
  );
}
