import "server-only";
import { cookies } from "next/headers";
import type { Locale } from "./i18n";

export const LOCALE_COOKIE = "c30_locale";

export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  const value = jar.get(LOCALE_COOKIE)?.value;
  return value === "en" ? "en" : "ar";
}
