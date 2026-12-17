import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { unreadCount } from "@/lib/notifications";
import { HeaderBar } from "@/components/shell";
import { BottomNav, TopNav, type NavItem } from "@/components/nav-links";
import {
  IconChart,
  IconHome,
  IconList,
  IconSettings,
  IconShield,
  IconTrend,
  IconUser,
} from "@/components/icons";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const locale = await getLocale();
  const t = makeT(locale);
  const isAdmin = user.role === "admin";

  const items: NavItem[] = isAdmin
    ? [
        { href: "/admin", label: t("admin.nav.overview"), icon: <IconHome width={18} height={18} /> },
        { href: "/admin/users", label: t("admin.nav.users"), icon: <IconUser width={18} height={18} /> },
        { href: "/admin/programs", label: t("admin.nav.programs"), icon: <IconList width={18} height={18} /> },
        { href: "/admin/reviews", label: t("admin.nav.reviews"), icon: <IconShield width={18} height={18} /> },
        { href: "/admin/settings", label: t("admin.nav.settings"), icon: <IconSettings width={18} height={18} /> },
      ]
    : [
        { href: "/dashboard", label: t("nav.dashboard"), icon: <IconHome width={19} height={19} /> },
        { href: "/plan", label: t("nav.plan"), icon: <IconList width={19} height={19} /> },
        { href: "/progress", label: t("nav.progress"), icon: <IconTrend width={19} height={19} /> },
        { href: "/reports", label: t("nav.reports"), icon: <IconChart width={19} height={19} /> },
        { href: "/profile", label: t("nav.profile"), icon: <IconUser width={19} height={19} /> },
      ];

  const unread = unreadCount(user.id);

  return (
    <div className="min-h-dvh">
      <HeaderBar locale={locale} unread={unread} nav={<TopNav items={items} />}>
        {isAdmin ? (
          <span className="hidden rounded-full border border-amber/30 bg-amber/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber sm:inline">
            {t("admin.badge")}
          </span>
        ) : null}
        <Link
          href={isAdmin ? "/admin" : "/profile"}
          className="grid h-9 w-9 place-items-center rounded-full bg-mint/15 text-xs font-bold text-mint"
          aria-label={t("nav.profile")}
        >
          {(user.fullName || user.email).slice(0, 1).toUpperCase()}
        </Link>
      </HeaderBar>
      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 lg:pb-14">{children}</main>
      <BottomNav items={items} />
    </div>
  );
}
