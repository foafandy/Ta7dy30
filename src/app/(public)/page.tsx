import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { getConfig } from "@/lib/adherence";
import { Brand, LocaleSwitch } from "@/components/shell";
import { IconArrow, IconCamera, IconCheck, IconShield, IconSpark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function WelcomePage() {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  const locale = await getLocale();
  const t = makeT(locale);
  const config = getConfig();
  // Kept empty because challenge selection is now automatic after registration.
  const levels: Array<{
    id: string;
    code: string;
    title_en: string;
    title_ar: string;
    description_en: string;
    description_ar: string;
    duration_days: number;
    weekly_training_days: number;
  }> = [];

  const steps = [
    ["welcome.step1.t", "welcome.step1.b"],
    ["welcome.step2.t", "welcome.step2.b"],
    ["welcome.step3.t", "welcome.step3.b"],
    ["welcome.step4.t", "welcome.step4.b"],
  ] as const;

  return (
    <div>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <Brand locale={locale} />
        <div className="flex items-center gap-2">
          <LocaleSwitch locale={locale} />
          <Link href="/login" className="btn-ghost btn-sm">
            {t("common.signIn")}
          </Link>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-6 lg:grid-cols-[1.15fr_0.85fr] lg:pb-20 lg:pt-12">
          <div className="rise">
            <p className="eyebrow">{t("welcome.eyebrow")}</p>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.08] tracking-tight text-[var(--color-sand)] sm:text-5xl lg:text-6xl">
              {locale === "ar" ? "ابدأ تحدي الـ30 يوم مجانًا" : "Start the 30-day challenge for free"}
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
              {locale === "ar"
                ? "خطة تدريب وغذاء مخصصة، متابعة يومية، وتحدٍ مفتوح للجميع بدون اشتراكات أو رسوم."
                : "A personalized training and nutrition plan with daily tracking—free and open to everyone, with no subscriptions or fees."}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="btn-primary px-6 py-3 text-sm">
                {t("welcome.start")}
                <IconArrow width={17} height={17} />
              </Link>
              <Link href="/login" className="btn-ghost px-6 py-3 text-sm">
                {t("welcome.haveAccount")}
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-2">
              <span className="chip">
                <IconShield width={13} height={13} className="text-mint" />
                {locale === "ar" ? "ملفات خاصة وروابط موقّعة" : "Private files, signed URLs"}
              </span>
              <span className="chip">
                <IconCamera width={13} height={13} className="text-mint" />
                {locale === "ar" ? "توثيق يومي بالصور والفيديو" : "Daily photo & video proof"}
              </span>
              <span className="chip">
                <IconSpark width={13} height={13} className="text-mint" />
                {locale === "ar" ? "تحليل آلي قابل للتغيير" : "Swappable AI analysis"}
              </span>
            </div>
          </div>

          <div className="relative">
            <div className="card relative overflow-hidden p-6">
              <div className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-mint/10 blur-2xl" />
              <p className="eyebrow">{t("dash.commitment")}</p>
              <div className="mt-4 flex items-center gap-5">
                <svg viewBox="0 0 120 120" className="h-28 w-28 -rotate-90">
                  <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(16,35,26,0.08)" strokeWidth="9" />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="url(#heroRing)"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${0.8 * 2 * Math.PI * 50} ${2 * Math.PI * 50}`}
                  />
                  <defs>
                    <linearGradient id="heroRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#0f9d63" />
                      <stop offset="100%" stopColor="#0a5f3a" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="space-y-3">
                  {[
                    { label: t("dash.workoutCompletion"), value: config.workoutWeight },
                    { label: t("dash.nutritionCompliance"), value: config.nutritionWeight },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex items-center justify-between gap-6 text-[11px] text-muted">
                        <span>{row.label}</span>
                        <span className="font-bold text-mint">{row.value}%</span>
                      </div>
                      <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-[var(--color-sand)]/8">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-mint to-leaf"
                          style={{ width: `${row.value}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <p className="mt-5 text-[11px] leading-relaxed text-muted">{t("dash.scoreExplain")}</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="card-tight">
                <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
                  {locale === "ar" ? "التحدي متاح للجميع" : "Open to everyone"}
                </p>
                <p className="mt-1.5 text-lg font-extrabold text-[var(--color-sand)]">{locale === "ar" ? "مجانًا" : "Free"}</p>
              </div>
              <div className="card-tight">
                <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
                  {t("report.monthly")}
                </p>
                <p className="mt-1.5 text-lg font-extrabold text-[var(--color-sand)]">30</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-14">
        <h2 className="h2 mb-5">{t("welcome.how.title")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([title, body], index) => (
            <div key={title} className="card">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-mint/30 bg-mint/10 text-xs font-bold text-mint">
                {index + 1}
              </span>
              <p className="mt-3 text-sm font-bold text-[var(--color-sand)]">{t(title)}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">{t(body)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="hidden">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="h2">{t("nav.challenges")}</h2>
              <p className="mt-1 text-sm text-muted">{locale === "ar" ? "تحديات تدريب وتغذية مجانية للجميع." : "Free training and nutrition challenges for everyone."}</p>
          </div>
          <Link href="/register" className="btn-ghost btn-sm">
            {t("welcome.start")}
          </Link>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {levels.map((level, index) => (
            <div
              key={level.id}
              className={`relative card ${index === 1 ? "border-mint/35 bg-mint/[0.06]" : ""}`}
            >
              {index === 1 ? (
                <span className="absolute end-4 top-4 rounded-full bg-mint px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                  {locale === "ar" ? "الأكثر اختيارًا" : "Popular"}
                </span>
              ) : null}
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-mint/80">
                {level.code === "L1" ? "LEVEL 1" : level.code === "L2" ? "LEVEL 2" : "LEVEL 3"}
              </p>
              <h3 className="mt-2 text-lg font-extrabold text-[var(--color-sand)]">
                {pick(locale, level.title_en, level.title_ar)}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {pick(locale, level.description_en, level.description_ar)}
              </p>
              <p className="mt-4 text-lg font-extrabold text-mint">{locale === "ar" ? "مجانًا" : "Free"}</p>
              <ul className="mt-4 space-y-1.5 text-[11px] text-muted">
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {t("challenges.days", { n: level.duration_days })}
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {t("challenges.perWeek", { n: level.weekly_training_days })}
                </li>
                <li className="flex items-center gap-2">
                  <IconCheck width={13} height={13} className="text-mint" />
                  {locale === "ar" ? "بدون اشتراك أو رسوم" : "No subscription or fees"}
                </li>
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16">
        <div className="card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h2 className="h2">{locale === "ar" ? "مكانك جاهز في التحدي" : "Your place in the challenge is ready"}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
              {locale === "ar" ? "سجّل وابدأ خطتك مجانًا — لا توجد أي اشتراكات مدفوعة." : "Sign up and start your plan for free—there are no paid subscriptions."}
            </p>
          </div>
          <Link href="/register" className="btn-primary px-6 py-3">
            {t("welcome.start")}
            <IconArrow width={17} height={17} />
          </Link>
        </div>
      </section>

      <footer className="border-t border-line/70 py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 text-[11px] text-muted">
          <span>© {new Date().getFullYear()} Ta7dy30</span>
          <span>
            {locale === "ar"
              ? "الأرقام في لوحة التحكم تُحسب من قاعدة البيانات، وليست قيمًا تجريبية."
              : "Dashboard numbers are computed from the database, never mocked."}
          </span>
        </div>
      </footer>
    </div>
  );
}
