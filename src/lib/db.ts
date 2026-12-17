import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : process.env.VERCEL
    // Vercel's deployment directory is read-only at runtime. The temporary
    // directory keeps the serverless function from failing during startup;
    // persistent production data should eventually move to a hosted database.
    ? path.join(os.tmpdir(), "ta7dy30-data")
    : path.join(process.cwd(), "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

function createDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const file = path.join(DATA_DIR, "commit30.db");
  const instance = new Database(file);
  instance.pragma("journal_mode = WAL");
  instance.pragma("foreign_keys = ON");
  instance.pragma("busy_timeout = 5000");
  const schema = fs.readFileSync(path.join(process.cwd(), "src/lib/schema.sql"), "utf8");
  instance.exec(schema);
  const paymentColumns = instance.prepare("PRAGMA table_info(payments)").all() as Array<{ name: string }>;
  const exerciseColumns = instance.prepare("PRAGMA table_info(exercises)").all() as Array<{ name: string }>;
  if (!exerciseColumns.some((column) => column.name === "equipment")) {
    instance.exec("ALTER TABLE exercises ADD COLUMN equipment TEXT NOT NULL DEFAULT 'bodyweight'");
    instance.exec(`
      UPDATE exercises SET equipment = CASE
        WHEN lower(name_en) LIKE '%dumbbell%' OR lower(name_en) LIKE '%goblet%' OR lower(name_en) LIKE '%arnold press%' OR lower(name_en) LIKE '%lateral raise%' OR lower(name_en) LIKE '%biceps curl%' OR lower(name_en) LIKE '%hammer curl%' THEN 'dumbbells'
        WHEN lower(name_en) LIKE '%barbell%' OR lower(name_en) LIKE '%deadlift%' OR lower(name_en) LIKE '%bench press%' OR lower(name_en) LIKE '%squat%' AND lower(name_en) NOT LIKE '%bodyweight%' THEN 'barbell'
        WHEN lower(name_en) LIKE '%cable%' OR lower(name_en) LIKE '%pulldown%' OR lower(name_en) LIKE '%leg press%' OR lower(name_en) LIKE '%machine%' THEN 'machines'
        WHEN lower(name_en) LIKE '%band%' THEN 'bands'
        ELSE 'bodyweight'
      END
    `);
  }
  instance.exec(`
    UPDATE exercises SET equipment = CASE
      WHEN lower(name_en) LIKE '%dumbbell%' OR lower(name_en) LIKE '%goblet%' OR lower(name_en) LIKE '%arnold press%' OR lower(name_en) LIKE '%lateral raise%' OR lower(name_en) LIKE '%biceps curl%' OR lower(name_en) LIKE '%hammer curl%' THEN 'dumbbells'
      WHEN lower(name_en) LIKE '%barbell%' OR lower(name_en) LIKE '%deadlift%' OR lower(name_en) LIKE '%bench press%' OR (lower(name_en) LIKE '%squat%' AND lower(name_en) NOT LIKE '%bodyweight%') THEN 'barbell'
      WHEN lower(name_en) LIKE '%cable%' OR lower(name_en) LIKE '%pulldown%' OR lower(name_en) LIKE '%leg press%' OR lower(name_en) LIKE '%machine%' THEN 'machines'
      WHEN lower(name_en) LIKE '%band%' THEN 'bands'
      ELSE 'bodyweight'
    END
  `);
  if (!paymentColumns.some((column) => column.name === "payment_url")) {
    instance.exec("ALTER TABLE payments ADD COLUMN payment_url TEXT");
  }
  if (!paymentColumns.some((column) => column.name === "payment_method")) {
    instance.exec("ALTER TABLE payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'choose'");
  }
  if (!paymentColumns.some((column) => column.name === "payment_proof_media_id")) {
    instance.exec(
      "ALTER TABLE payments ADD COLUMN payment_proof_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL"
    );
  }
  instance.exec(`
    UPDATE payments SET payment_method = 'instapay' WHERE payment_method = 'instapay_manual';
    UPDATE payments
       SET provider = 'manual', payment_method = 'choose', provider_ref = NULL, payment_url = NULL
     WHERE status = 'pending' AND payment_method IN ('paymob_instapay', 'paymob_cash');
  `);
  const now = new Date().toISOString();
  instance
    .prepare(
      `INSERT OR IGNORE INTO adherence_config (id, updated_at) VALUES (1, ?)`
    )
    .run(now);
  return instance;
}

const globalForDb = globalThis as unknown as { __commit30db?: Database.Database };
export const db: Database.Database = globalForDb.__commit30db ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__commit30db = db;

export const uid = (prefix = "") =>
  (prefix ? prefix + "_" : "") + crypto.randomBytes(9).toString("base64url");
export const nowIso = () => new Date().toISOString();

export function get<T = unknown>(sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined;
}
export function all<T = unknown>(sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}
export function run(sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...(params as never[]));
}
export function tx<T>(fn: () => T): T {
  return db.transaction(fn)();
}

export function audit(entry: {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  meta?: unknown;
}) {
  run(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity, entity_id, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    uid("log"),
    entry.actorId ?? null,
    entry.actorRole ?? null,
    entry.action,
    entry.entity,
    entry.entityId ?? null,
    entry.meta === undefined ? null : JSON.stringify(entry.meta),
    nowIso()
  );
}

export function getSetting(key: string, fallback: string): string {
  const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, key);
  return row?.value ?? fallback;
}
export function setSetting(key: string, value: string) {
  run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    value,
    nowIso()
  );
}

export type Json = Record<string, unknown> | unknown[] | null;

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value) as T | null | undefined;
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}
