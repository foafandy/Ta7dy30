import type { Metadata, Viewport } from "next";
import { dirOf } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { ensureSeed } from "@/lib/seed";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ta7dy30 — 30-day commitment challenge",
  description:
    "A commitment-based fitness platform: personalized 30-day plans, verified daily tracking and a real adherence score.",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  ensureSeed();
  const locale = await getLocale();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body>{children}</body>
    </html>
  );
}
