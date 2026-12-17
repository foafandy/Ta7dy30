"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit, get, nowIso, run, uid } from "@/lib/db";
import {
  createSession,
  destroySession,
  getCurrentUser,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { LOCALE_COOKIE } from "@/lib/locale";
import type { Locale } from "@/lib/i18n";

function safeNext(value: FormDataEntryValue | null, fallback: string) {
  const raw = typeof value === "string" ? value : "";
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}

export async function registerAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  const locale: Locale = (await cookies()).get(LOCALE_COOKIE)?.value === "en" ? "en" : "ar";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/register?e=email");
  if (password.length < 8) redirect("/register?e=weak");
  if (fullName.length < 2) redirect("/register?e=name");
  if (get(`SELECT id FROM users WHERE email = ?`, email)) redirect("/register?e=exists");

  const now = nowIso();
  const id = uid("usr");
  run(
    `INSERT INTO users (id, email, password_hash, role, locale, status, created_at, updated_at)
     VALUES (?,?,?,'client',?,'active',?,?)`,
    id,
    email,
    hashPassword(password),
    locale,
    now,
    now
  );
  run(
    `INSERT INTO user_profiles (user_id, full_name, preferred_locale, created_at, updated_at)
     VALUES (?,?,?,?,?)`,
    id,
    fullName.slice(0, 120),
    locale,
    now,
    now
  );
  audit({ actorId: id, actorRole: "client", action: "user.registered", entity: "users", entityId: id });
  await createSession(id, (await headers()).get("user-agent"));
  redirect("/assessment");
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(formData.get("next"), "");

  const user = get<{ id: string; password_hash: string; role: string; status: string; locale: string }>(
    `SELECT id, password_hash, role, status, locale FROM users WHERE email = ?`,
    email
  );
  if (!user || !verifyPassword(password, user.password_hash)) redirect("/login?e=invalid");
  if (user.status !== "active") redirect("/login?e=suspended");

  const jar = await cookies();
  jar.set(LOCALE_COOKIE, user.locale === "en" ? "en" : "ar", {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  await createSession(user.id, (await headers()).get("user-agent"));
  audit({ actorId: user.id, actorRole: user.role, action: "user.login", entity: "users", entityId: user.id });
  redirect(next || (user.role === "admin" ? "/admin" : "/dashboard"));
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function setLocaleAction(formData: FormData) {
  const raw = formData.get("locale");
  const locale: Locale = raw === "en" ? "en" : "ar";
  const jar = await cookies();
  jar.set(LOCALE_COOKIE, locale, {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  const user = await getCurrentUser();
  if (user) {
    run(`UPDATE users SET locale = ?, updated_at = ? WHERE id = ?`, locale, nowIso(), user.id);
    run(`UPDATE user_profiles SET preferred_locale = ?, updated_at = ? WHERE user_id = ?`, locale, nowIso(), user.id);
  }
  const referer = (await headers()).get("referer");
  let target = "/";
  if (referer) {
    try {
      const url = new URL(referer);
      target = `${url.pathname}${url.search}`;
    } catch {
      target = "/";
    }
  }
  redirect(target);
}
