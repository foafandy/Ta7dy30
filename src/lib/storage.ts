import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { UPLOAD_DIR, all, get, nowIso, run, uid } from "./db";

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

export type MediaKind =
  | "body_front"
  | "body_side"
  | "body_back"
  | "meal"
  | "workout"
  | "progress";

export type SavedMedia = {
  id: string;
  mime: string;
  bytes: number;
  kind: MediaKind;
  storageKey: string;
  checksum: string;
};

function secret() {
  return process.env.APP_SECRET || "commit30-development-secret-please-change";
}

/**
 * Stores an uploaded file in private storage (outside the web root) and records
 * its metadata. Access is only possible through a signed, expiring URL.
 */
export async function saveUpload(
  file: File | null | undefined,
  userId: string,
  kind: MediaKind
): Promise<SavedMedia | null> {
  if (!file || !file.size) return null;
  const mime = file.type || "application/octet-stream";
  const isImage = IMAGE_TYPES.has(mime);
  const isVideo = VIDEO_TYPES.has(mime);
  if (!isImage && !isVideo) {
    throw new Error("UNSUPPORTED_TYPE");
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) throw new Error("IMAGE_TOO_LARGE");
  if (isVideo && file.size > MAX_VIDEO_BYTES) throw new Error("VIDEO_TOO_LARGE");

  const id = uid("med");
  const ext = EXT[mime] ?? "bin";
  const key = `${userId}/${id}.${ext}`;
  const target = path.join(UPLOAD_DIR, key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(target, buffer);
  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");

  run(
    `INSERT INTO media_files (id, user_id, kind, storage_key, original_name, mime, bytes, checksum, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    id,
    userId,
    kind,
    key,
    file.name?.slice(0, 200) ?? null,
    mime,
    buffer.byteLength,
    checksum,
    nowIso()
  );
  return { id, mime, bytes: buffer.byteLength, kind, storageKey: key, checksum };
}

export function getMedia(mediaId: string) {
  return get<{
    id: string;
    user_id: string;
    storage_key: string;
    mime: string;
    bytes: number;
    kind: string;
    original_name: string | null;
  }>(`SELECT id, user_id, storage_key, mime, bytes, kind, original_name FROM media_files WHERE id = ?`, mediaId);
}

export function filePathFor(storageKey: string) {
  const resolved = path.resolve(UPLOAD_DIR, storageKey);
  if (!resolved.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) throw new Error("Invalid path");
  return resolved;
}

/** Signed, expiring URL for private media. */
export function signedUrl(mediaId: string, ttlSeconds = 60 * 30) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac("sha256", secret())
    .update(`${mediaId}.${exp}`)
    .digest("base64url");
  return `/api/media/${mediaId}?exp=${exp}&sig=${sig}`;
}

export function verifySignature(mediaId: string, exp: string | null, sig: string | null) {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto
    .createHmac("sha256", secret())
    .update(`${mediaId}.${expNum}`)
    .digest("base64url");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
  } catch {
    return false;
  }
}

export function deleteMedia(mediaId: string) {
  const media = getMedia(mediaId);
  if (!media) return;
  try {
    fs.rmSync(filePathFor(media.storage_key), { force: true });
  } catch {
    /* file already gone */
  }
  run(`DELETE FROM media_files WHERE id = ?`, mediaId);
}

export function deleteAllUserMedia(userId: string) {
  const files = all<{ id: string; storage_key: string }>(
    `SELECT id, storage_key FROM media_files WHERE user_id = ?`,
    userId
  );
  for (const f of files) {
    try {
      fs.rmSync(filePathFor(f.storage_key), { force: true });
    } catch {
      /* ignore */
    }
  }
  fs.rmSync(path.join(UPLOAD_DIR, userId), { recursive: true, force: true });
  run(`DELETE FROM media_files WHERE user_id = ?`, userId);
}
