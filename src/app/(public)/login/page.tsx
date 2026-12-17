import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { loginAction } from "@/app/actions/auth";
import { Brand } from "@/components/shell";
import { Field, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; next?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  const locale = await getLocale();
  const t = makeT(locale);
  const { e, next } = await searchParams;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-8 flex justify-center">
        <Brand locale={locale} />
      </div>
      <div className="card rise">
        <h1 className="h2">{t("auth.login.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("auth.login.sub")}</p>
        {e === "invalid" ? (
          <div className="mt-4">
            <Notice tone="danger">{t("auth.invalid")}</Notice>
          </div>
        ) : null}
        {e === "suspended" ? (
          <div className="mt-4">
            <Notice tone="danger">{t("auth.suspended")}</Notice>
          </div>
        ) : null}
        <form action={loginAction} className="mt-6 space-y-4">
          <input type="hidden" name="next" value={next ?? ""} />
          <Field label={t("common.email")}>
            <input
              className="input"
              type="email"
              name="email"
              autoComplete="email"
              required
              dir="ltr"
              placeholder="you@example.com"
            />
          </Field>
          <Field label={t("common.password")}>
            <input className="input" type="password" name="password" autoComplete="current-password" required minLength={8} />
          </Field>
          <button type="submit" className="btn-primary w-full py-3">
            {t("common.signIn")}
          </button>
        </form>
        <p className="mt-5 text-center text-xs text-muted">
          {t("auth.noAccount")}{" "}
          <Link href="/register" className="font-semibold text-mint hover:underline">
            {t("common.signUp")}
          </Link>
        </p>
      </div>
      <p className="mt-6 text-center text-[11px] leading-relaxed text-muted">
        {locale === "ar"
          ? "حساب المدير يُنشأ تلقائيًا عند أول تشغيل، وتُكتب بياناته في data/admin-credentials.txt"
          : "The admin account is bootstrapped on first run; credentials are written to data/admin-credentials.txt"}
      </p>
    </div>
  );
}
