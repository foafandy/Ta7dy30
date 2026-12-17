import Link from "next/link";
import type { ReactNode } from "react";
import { dirOf, makeT, type Locale } from "@/lib/i18n";
import { setLocaleAction } from "@/app/actions/auth";
import { IconBell } from "./icons";

export function Brand({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const t = makeT(locale);
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-mint to-leaf text-white shadow-[0_6px_20px_-6px_rgba(15,124,75,0.35)]">
        <span className="grid h-[26px] w-[26px] place-items-center rounded-full border-2 border-white text-[10px] font-black leading-none tracking-[-0.08em]">
          30
        </span>
      </span>
      {!compact ? (
        <span className="flex flex-col leading-none">
          <span className="text-sm font-extrabold tracking-tight text-[var(--color-sand)]">{t("app.name")}</span>
          <span className="mt-1 hidden text-[9px] font-semibold uppercase tracking-[0.16em] text-muted sm:block">
            {t("app.tagline")}
          </span>
        </span>
      ) : null}
    </Link>
  );
}

export function LocaleSwitch({ locale }: { locale: Locale }) {
  const next: Locale = locale === "ar" ? "en" : "ar";
  return (
    <form action={setLocaleAction}>
      <input type="hidden" name="locale" value={next} />
      <button
        type="submit"
        className="rounded-full border border-line px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted transition hover:border-mint/50 hover:text-mint"
        aria-label={next === "en" ? "Switch to English" : "التبديل إلى العربية"}
      >
        {next === "ar" ? "عربي" : "EN"}
      </button>
    </form>
  );
}

export function HeaderBar({
  locale,
  children,
  unread,
  nav,
}: {
  locale: Locale;
  children?: ReactNode;
  unread?: number;
  nav?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Brand locale={locale} />
        {nav}
        <div className="flex items-center gap-2">
          <LocaleSwitch locale={locale} />
          {children}
          <Link
            href="/notifications"
            className="relative grid h-9 w-9 place-items-center rounded-full border border-line text-muted transition hover:border-mint/40 hover:text-mint"
            aria-label="notifications"
          >
            <IconBell width={17} height={17} />
            {unread ? (
              <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-mint px-1 text-[9px] font-bold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Ambient({ locale }: { locale: Locale }) {
  return <div aria-hidden className={`pointer-events-none ${dirOf(locale)}`} />;
}
