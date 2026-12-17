import "server-only";
import { all } from "../db";
import { computePerceptualHash, hammingDistance, isReliableHash } from "./phash";

export type FindingSeverity = "low" | "medium" | "high";

export type AuthFinding = {
  code: string;
  severity: FindingSeverity;
  detail: string;
};

export type DuplicateCandidate = {
  id: string;
  media_id: string;
  task_id: string | null;
  checksum: string | null;
  perceptual_hash: string | null;
  uploaded_at: string;
};

export type DuplicateMatch = {
  mediaUploadId: string;
  mediaId: string;
  method: "checksum" | "perceptual_hash";
  distance: number | null;
  threshold: number | null;
  scope: "same_task" | "same_user" | "global";
  isDuplicate: boolean;
};

export type AuthenticityReport = {
  perceptualHash: string | null;
  hashBits: number;
  findings: AuthFinding[];
  duplicates: DuplicateMatch[];
  suspicious: boolean;
  rejects: boolean;
};

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
const MIN_BYTES = 8 * 1024;

function envInt(name: string, fallback: number) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

/** Magic-byte sniffing: the declared content-type is never trusted on its own. */
export function sniffMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3)
    return "video/webm";
  const brand = buffer.subarray(4, 12).toString("ascii");
  if (brand.includes("ftyp")) {
    const code = brand.slice(0, 4);
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(code)) return "image/heic";
    if (code === "qt  ") return "video/quicktime";
    if (["isom", "iso2", "mp41", "mp42", "avc1", "dash", "M4V "].includes(code)) return "video/mp4";
  }
  return null;
}

function sameFamily(declared: string, sniffed: string | null) {
  if (!sniffed) return false;
  if (declared === sniffed) return true;
  if (declared === "image/heif" && sniffed === "image/heic") return true;
  if (declared.startsWith("image/") && sniffed.startsWith("image/")) {
    // HEIC images are frequently mislabelled by mobile browsers.
    return declared.includes("heic") || declared.includes("heif");
  }
  return false;
}

export function validateFileBasics(input: {
  declaredMime: string;
  buffer: Buffer;
  kind: "image" | "video";
}) {
  const findings: AuthFinding[] = [];
  const sniffed = sniffMime(input.buffer);
  const isImage = sniffed?.startsWith("image/") ?? false;
  const isVideo = sniffed?.startsWith("video/") ?? false;

  if (input.kind === "image" && !isImage) {
    findings.push({
      code: "file_type_mismatch",
      severity: "high",
      detail: `Expected an image but the file content is ${sniffed ?? "unrecognised"}.`,
    });
  }
  if (input.kind === "video" && !isVideo && !isImage) {
    findings.push({
      code: "file_type_mismatch",
      severity: "high",
      detail: `Expected a video but the file content is ${sniffed ?? "unrecognised"}.`,
    });
  }
  if (sniffed && !sameFamily(input.declaredMime, sniffed)) {
    findings.push({
      code: "content_type_mismatch",
      severity: "medium",
      detail: `Declared ${input.declaredMime} but the file content looks like ${sniffed}.`,
    });
  }
  if (input.kind === "image" && input.buffer.byteLength > MAX_IMAGE_BYTES) {
    findings.push({ code: "image_too_large", severity: "high", detail: "Image exceeds 12 MB." });
  }
  if (input.kind === "video" && input.buffer.byteLength > MAX_VIDEO_BYTES) {
    findings.push({ code: "video_too_large", severity: "high", detail: "Video exceeds 60 MB." });
  }
  if (input.buffer.byteLength < 2 * 1024) {
    findings.push({
      code: "file_too_small",
      severity: "medium",
      detail: "File is smaller than 2 KB, which usually means a thumbnail or a broken capture.",
    });
  } else if (input.buffer.byteLength < MIN_BYTES) {
    findings.push({
      code: "low_file_size",
      severity: "low",
      detail: "File is under 8 KB; compression may hide detail in the photo.",
    });
  }
  return {
    findings,
    sniffed,
    rejects: findings.some((f) => f.severity === "high"),
  };
}

/** Client-reported capture time is advisory only; it is never proof of authenticity. */
export function timestampFindings(capturedAt: string | null, uploadedAt: string) {
  const findings: AuthFinding[] = [];
  const uploaded = new Date(uploadedAt).getTime();
  if (!capturedAt) {
    findings.push({
      code: "capture_time_missing",
      severity: "low",
      detail: "No capture timestamp was supplied by the device.",
    });
    return findings;
  }
  const captured = new Date(capturedAt).getTime();
  if (!Number.isFinite(captured)) {
    findings.push({
      code: "capture_time_invalid",
      severity: "low",
      detail: "The supplied capture timestamp could not be parsed.",
    });
    return findings;
  }
  if (captured - uploaded > 5 * 60 * 1000) {
    findings.push({
      code: "capture_time_in_future",
      severity: "medium",
      detail: "The capture timestamp is in the future.",
    });
  }
  if (uploaded - captured > 7 * 24 * 60 * 60 * 1000) {
    findings.push({
      code: "capture_time_stale",
      severity: "low",
      detail: "The photo/video claims to be more than 7 days old.",
    });
  }
  return findings;
}

export function findDuplicates(input: {
  userId: string;
  taskId: string | null;
  checksum: string;
  perceptualHash: string | null;
}): DuplicateMatch[] {
  const threshold = envInt("DUPLICATE_PHASH_THRESHOLD", 8);
  const rows = all<DuplicateCandidate>(
    `SELECT id, media_id, task_id, checksum, perceptual_hash, uploaded_at
       FROM media_uploads
      WHERE user_id = ? OR perceptual_hash IS NOT NULL
      ORDER BY uploaded_at DESC LIMIT 400`,
    input.userId
  );
  const matches: DuplicateMatch[] = [];
  for (const row of rows) {
    const scope: DuplicateMatch["scope"] =
      input.taskId && row.task_id === input.taskId
        ? "same_task"
        : row.task_id !== null && input.taskId !== null
          ? "global"
          : "same_user";
    if (row.checksum && row.checksum === input.checksum) {
      matches.push({
        mediaUploadId: row.id,
        mediaId: row.media_id,
        method: "checksum",
        distance: 0,
        threshold: 0,
        scope,
        isDuplicate: true,
      });
      continue;
    }
    if (
      input.perceptualHash &&
      row.perceptual_hash &&
      isReliableHash(input.perceptualHash) &&
      isReliableHash(row.perceptual_hash)
    ) {
      const distance = hammingDistance(input.perceptualHash, row.perceptual_hash);
      if (distance <= threshold) {
        matches.push({
          mediaUploadId: row.id,
          mediaId: row.media_id,
          method: "perceptual_hash",
          distance,
          threshold,
          scope,
          isDuplicate: true,
        });
      }
    }
  }
  return matches.slice(0, 5);
}

function isSuspicious(findings: AuthFinding[], duplicates: DuplicateMatch[]) {
  const seriousFinding = findings.some((f) => f.severity !== "low");
  // A global perceptual match alone is a signal, not evidence; exact bytes and
  // matches inside the same account/task are what make an upload suspicious.
  const relevantDuplicate = duplicates.some(
    (d) => d.method === "checksum" || d.scope !== "global"
  );
  return seriousFinding || relevantDuplicate;
}

export async function inspectUpload(input: {
  declaredMime: string;
  buffer: Buffer;
  kind: "image" | "video";
  userId: string;
  taskId: string | null;
  checksum: string;
  capturedAt: string | null;
  uploadedAt: string;
}): Promise<AuthenticityReport> {
  const basics = validateFileBasics(input);
  const findings: AuthFinding[] = [...basics.findings];

  if (input.kind === "image" && basics.sniffed?.startsWith("image/")) {
    const isHeic = basics.sniffed.includes("heic");
    const phash = await computePerceptualHash(input.buffer);
    if (!phash) {
      findings.push({
        code: "perceptual_hash_unavailable",
        severity: isHeic ? "low" : "medium",
        detail: isHeic
          ? "HEIC image could not be hashed; duplicate detection is limited."
          : "The image could not be decoded for duplicate detection.",
      });
    }
    findings.push(...timestampFindings(input.capturedAt, input.uploadedAt));
    const duplicates = findDuplicates({
      userId: input.userId,
      taskId: input.taskId,
      checksum: input.checksum,
      perceptualHash: phash?.hash ?? null,
    });
    const exact = duplicates.find((d) => d.method === "checksum");
    const visual = duplicates.find((d) => d.method === "perceptual_hash");
    if (exact) {
      findings.push({
        code: "duplicate_file",
        severity: "high",
        detail: "These exact bytes were already uploaded by this account.",
      });
    } else if (visual) {
      findings.push({
        code: "duplicate_image",
        severity: "medium",
        detail: `This image is visually near-identical to an earlier upload (hash distance ${visual.distance}).`,
      });
    }
    return {
      perceptualHash: phash?.hash ?? null,
      hashBits: phash?.bits ?? 0,
      findings,
      duplicates,
      suspicious: isSuspicious(findings, duplicates),
      rejects: basics.rejects,
    };
  }

  // Video perceptual hashing needs frame extraction; the pose engine performs it
  // when it is configured. Here we only validate the container and timestamps.
  findings.push(...timestampFindings(input.capturedAt, input.uploadedAt));
  const duplicates = findDuplicates({
    userId: input.userId,
    taskId: input.taskId,
    checksum: input.checksum,
    perceptualHash: null,
  });
  if (duplicates.some((d) => d.method === "checksum")) {
    findings.push({
      code: "duplicate_file",
      severity: "high",
      detail: "These exact bytes were already uploaded by this account.",
    });
  }
  return {
    perceptualHash: null,
    hashBits: 0,
    findings,
    duplicates,
    suspicious: isSuspicious(findings, duplicates),
    rejects: basics.rejects,
  };
}
