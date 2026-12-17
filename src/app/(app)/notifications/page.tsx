import Link from "next/link";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { listNotifications } from "@/lib/notifications";
import { markNotificationsReadAction } from "@/app/actions/client";
import { Empty, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const items = listNotifications(user.id);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        eyebrow={t("app.name")}
        title={t("notif.title")}
        action={
          items.some((item) => !item.read_at) ? (
            <form action={markNotificationsReadAction}>
              <button type="submit" className="btn-ghost btn-sm">
                {t("notif.markAll")}
              </button>
            </form>
          ) : null
        }
      />
      {items.length === 0 ? (
        <Empty title={t("notif.empty")} action={t("common.backHome")} href="/dashboard" />
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const title = locale === "ar" ? item.title_ar : item.title_en;
            const body = locale === "ar" ? item.body_ar : item.body_en;
            const content = (
              <div
                className={`flex items-start gap-3 rounded-xl border px-4 py-3 transition ${
                  item.read_at ? "border-line bg-ink/40" : "border-mint/25 bg-mint/[0.06]"
                }`}
              >
                <span
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${item.read_at ? "bg-muted/40" : "bg-mint"}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-sand">{title}</p>
                  {body ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{body}</p> : null}
                  <p className="mt-1 text-[10px] text-muted/70">
                    {new Date(item.created_at).toLocaleString(locale)}
                  </p>
                </div>
              </div>
            );
            return (
              <li key={item.id}>
                {item.link ? (
                  <Link href={item.link} className="block">
                    {content}
                  </Link>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
