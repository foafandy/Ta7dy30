import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { logoutAction } from "@/app/actions/auth";
import { LocaleSwitch } from "@/components/shell";
import { SideNav, type NavItem } from "@/components/nav-links";
import {
  IconChart,
  IconClipboard,
  IconHome,
  IconList,
  IconSettings,
  IconShield,
  IconUsers,
  IconWallet,
} from "@/components/icons";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);

  const items: NavItem[] = [
    { href: "/admin", label: t("admin.nav.overview"), icon: <IconHome width={18} height={18} /> },
    { href: "/admin/users", label: t("admin.nav.users"), icon: <IconUsers width={18} height={18} /> },
    { href: "/admin/programs", label: t("admin.nav.programs"), icon: <IconList width={18} height={18} /> },
    { href: "/admin/reviews", label: t("admin.nav.reviews"), icon: <IconShield width={18} height={18} /> },
    { href: "/admin/refunds", label: t("admin.nav.refunds"), icon: <IconClipboard width={18} height={18} /> },
    { href: "/admin/payments", label: t("admin.nav.payments"), icon: <IconWallet width={18} height={18} /> },
    { href: "/admin/reports", label: t("admin.nav.reports"), icon: <IconChart width={18} height={18} /> },
    { href: "/admin/settings", label: t("admin.nav.settings"), icon: <IconSettings width={18} height={18} /> },
  ];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-ink/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-mint to-leaf text-white">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M5 15c0-5 4-9 9-10 1 5-2 10-9 10Z" />
                  <path d="M5 19c2-4 5-6 9-7" />
                </svg>
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-sm font-extrabold text-[var(--color-sand)]">{t("app.name")}</span>
                <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-amber">
                  {t("admin.badge")}
                </span>
              </span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-muted sm:inline">{admin.email}</span>
            <LocaleSwitch locale={locale} />
            <form action={logoutAction}>
              <button type="submit" className="btn-ghost btn-sm">
                {t("common.signOut")}
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="sticky top-24 flex flex-col gap-1">
            <SideNav items={items} />
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <div className="mb-4 lg:hidden">
            <SideNav items={items} />
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
