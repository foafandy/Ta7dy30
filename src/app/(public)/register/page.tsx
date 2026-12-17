import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { registerAction } from "@/app/actions/auth";
import { Brand, LocaleSwitch } from "@/components/shell";
import { Field, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  const locale = await getLocale();
  const t = makeT(locale);
  const { e } = await searchParams;

  const error =
    e === "exists" ? t("auth.exists") : e === "weak" ? t("auth.weakPassword") : e ? t("common.error") : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-8 flex items-center justify-between">
        <Brand locale={locale} />
        <LocaleSwitch locale={locale} />
      </div>
      <div className="card rise">
        <h1 className="h2">{t("auth.register.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("auth.register.sub")}</p>
        {error ? (
          <div className="mt-4">
            <Notice tone="danger">{error}</Notice>
          </div>
        ) : null}
        <form action={registerAction} className="mt-6 space-y-4">
          <Field label={t("common.name")}>
            <input className="input" name="fullName" required minLength={2} maxLength={120} autoComplete="name" />
          </Field>
          <Field label={t("common.email")}>
            <input className="input" type="email" name="email" required dir="ltr" autoComplete="email" />
          </Field>
          <Field label={t("common.password")} hint={t("auth.weakPassword")}>
            <input className="input" type="password" name="password" required minLength={8} autoComplete="new-password" />
          </Field>
          <button type="submit" className="btn-primary w-full py-3">
            {t("common.signUp")}
          </button>
        </form>
        <p className="mt-5 text-center text-xs text-muted">
          {t("auth.hasAccount")}{" "}
          <Link href="/login" className="font-semibold text-mint hover:underline">
            {t("common.signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
