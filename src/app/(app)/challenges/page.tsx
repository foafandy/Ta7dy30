import Link from "next/link";
import { redirect } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { recommendLevel } from "@/lib/plans";
import { startChallengeAction } from "@/app/actions/client";
import { IconCheck } from "@/components/icons";
import { Notice, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

type Row = {
  challenge_id: string;
  code: string;
  level_name_en: string;
  level_name_ar: string;
  title_en: string;
  title_ar: string;
  summary_en: string | null;
  summary_ar: string | null;
  weekly_training_days: number;
  duration_days: number;
  price_cents: number;
  currency: string;
  refund_threshold_pct: number;
};

export default async function ChallengesPage({
  searchParams,
}: {
  searchParams: Promise<{ recommended?: string; e?: string }>;
}) {
  const user = await requireClient();
  if (!user.assessmentCompletedAt) redirect("/assessment");
  const locale = await getLocale();
  const t = makeT(locale);
  const { recommended, e } = await searchParams;

  const live = get<{ id: string; status: string }>(
    `SELECT id, status FROM challenge_enrollments
      WHERE user_id = ? AND status IN ('awaiting_payment','active') LIMIT 1`,
    user.id
  );
  const profile = get<{ experience: string | null; fitness_goal: string | null }>(
    `SELECT experience, fitness_goal FROM user_profiles WHERE user_id = ?`,
    user.id
  );
  const suggested = recommended ?? recommendLevel(profile ?? {});

  const rows = all<Row>(
    `SELECT c.id AS challenge_id, l.code, l.name_en AS level_name_en, l.name_ar AS level_name_ar,
            c.title_en, c.title_ar, c.summary_en, c.summary_ar, l.weekly_training_days,
            c.duration_days, c.price_cents, c.currency, c.refund_threshold_pct
       FROM challenges c JOIN fitness_levels l ON l.id = c.level_id
      WHERE c.status = 'open' AND l.active = 1
      ORDER BY l.sort_order`
  );

  return (
    <div>
      <PageHeader
        eyebrow={t("app.tagline")}
        title={t("challenges.title")}
        sub={t("challenges.sub")}
      />
      {e === "unavailable" ? (
        <div className="mb-4">
          <Notice tone="danger">{locale === "ar" ? "هذا التحدي غير متاح الآن." : "This challenge is not open."}</Notice>
        </div>
      ) : null}
      {e === "payment_setup" ? (
        <div className="mb-4">
          <Notice tone="danger">
            {locale === "ar"
              ? "أكمل بيانات Paymob Test في ملف .env.local ثم أعد تشغيل التطبيق."
              : "Add the Paymob Test settings to .env.local, then restart the app."}
          </Notice>
        </div>
      ) : null}
      {e === "payment_failed" ? (
        <div className="mb-4">
          <Notice tone="danger">
            {locale === "ar"
              ? "تعذر إنشاء صفحة الدفع. راجع إعدادات Paymob Test ثم أعد المحاولة."
              : "Could not create the payment page. Check the Paymob Test settings and try again."}
          </Notice>
        </div>
      ) : null}
      {live ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber/25 bg-amber/[0.06] px-4 py-3">
          <p className="text-sm text-amber/90">
            {live.status === "awaiting_payment" ? t("checkout.pending") : t("challenges.enrolled")}
          </p>
          <Link href="/dashboard" className="btn-primary btn-sm">
            {t("challenges.continue")}
          </Link>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        {rows.map((row) => {
          const isSuggested = row.code === suggested;
          return (
            <div
              key={row.challenge_id}
              className={`card relative flex flex-col ${isSuggested ? "border-mint/40 bg-mint/[0.06]" : ""}`}
            >
              {isSuggested ? (
                <span className="absolute end-4 top-4 rounded-full bg-mint px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                  {t("challenges.recommended")}
                </span>
              ) : null}
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-mint/80">{row.code}</p>
              <h2 className="mt-2 text-lg font-extrabold text-[var(--color-sand)]">
                {pick(locale, row.title_en, row.title_ar)}
              </h2>
              <p className="mt-1 text-xs text-muted">{pick(locale, row.level_name_en, row.level_name_ar)}</p>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                {pick(locale, row.summary_en, row.summary_ar)}
              </p>
              <ul className="mt-4 space-y-1.5 text-[11px] text-muted">
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {t("challenges.days", { n: row.duration_days })}
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {t("challenges.perWeek", { n: row.weekly_training_days })}
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {t("challenges.refundAt", { n: row.refund_threshold_pct })}
                </li>
              </ul>
              <p className="mt-5 text-sm font-semibold text-mint">
                {locale === "ar" ? "مجانًا — متاح للجميع" : "Free — open to everyone"}
              </p>
              <form action={startChallengeAction} className="mt-4">
                <input type="hidden" name="challengeId" value={row.challenge_id} />
                <button
                  type="submit"
                  className={`w-full ${isSuggested ? "btn-primary" : "btn-ghost"}`}
                  disabled={Boolean(live)}
                >
                  {live ? t("challenges.enrolled") : t("challenges.join")}
                </button>
              </form>
            </div>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <Notice tone="warn">
          {locale === "ar" ? "لم ينشر البرنامج أي تحدي بعد." : "No challenges have been published yet."}
        </Notice>
      ) : null}
    </div>
  );
}
