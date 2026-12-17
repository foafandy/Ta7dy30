import "server-only";
import { cache } from "react";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { get, nowIso, run, uid } from "./db";
import type { Locale } from "./i18n";

const COOKIE = "c30_session";
const SESSION_DAYS = 30;

function appSecret() {
  return process.env.APP_SECRET || "commit30-development-secret-please-change";
}

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string) {
  try {
    const [algo, N, r, p, saltB64, hashB64] = stored.split("$");
    if (algo !== "scrypt") return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const actual = crypto.scryptSync(password, salt, expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

const tokenHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export async function createSession(userId: string, userAgent?: string | null) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  run(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    uid("ses"),
    userId,
    tokenHash(token),
    userAgent?.slice(0, 250) ?? null,
    expires.toISOString(),
    nowIso()
  );
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) run(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash(token));
  jar.delete(COOKIE);
}

export type SessionUser = {
  id: string;
  email: string;
  role: "client" | "admin";
  locale: Locale;
  status: string;
  fullName: string | null;
  assessmentCompletedAt: string | null;
};

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const row = get<{
    id: string;
    email: string;
    role: "client" | "admin";
    locale: Locale;
    status: string;
    full_name: string | null;
    assessment_completed_at: string | null;
    expires_at: string;
  }>(
    `SELECT u.id, u.email, u.role, u.locale, u.status,
            p.full_name, p.assessment_completed_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE s.token_hash = ?`,
    tokenHash(token)
  );
  if (!row) return null;
  if (row.expires_at < nowIso()) {
    run(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash(token));
    return null;
  }
  if (row.status !== "active") return null;
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    locale: row.locale,
    status: row.status,
    fullName: row.full_name,
    assessmentCompletedAt: row.assessment_completed_at,
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireClient(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}

export async function requireVerifiedUser(): Promise<SessionUser> {
  const user = await requireClient();
  if (!user.assessmentCompletedAt) redirect("/assessment");
  return user;
}

/** Defensive same-origin assertion for state-changing server actions. */
export async function assertSameOrigin() {
  const { headers } = await import("next/headers");
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("host");
  if (!origin || !host) return; // non-browser / server action transport
  try {
    if (new URL(origin).host !== host) throw new Error("Cross-origin request blocked");
  } catch {
    throw new Error("Cross-origin request blocked");
  }
}
