import "server-only";
import { get } from "../db";

export class UploadRateLimitError extends Error {
  code = "RATE_LIMITED";
  constructor(public window: "burst" | "daily", public limit: number) {
    super(`Upload rate limit reached (${window}, ${limit})`);
  }
}

function countSince(userId: string, since: string) {
  return (
    get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM media_uploads WHERE user_id = ? AND uploaded_at >= ?`,
      userId,
      since
    )?.n ?? 0
  );
}

/**
 * Server-side throttle for verified uploads. It is intentionally conservative:
 * a genuine daily meal + workout flow needs at most ~6 uploads per day, while
 * retakes and mistakes are still allowed.
 */
export function assertUploadAllowed(userId: string) {
  const now = Date.now();
  const burstLimit = Number(process.env.UPLOAD_BURST_LIMIT ?? 10);
  const dailyLimit = Number(process.env.UPLOAD_DAILY_LIMIT ?? 40);
  const burstSince = new Date(now - 10 * 60 * 1000).toISOString();
  const dailySince = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  if (countSince(userId, burstSince) >= burstLimit) {
    throw new UploadRateLimitError("burst", burstLimit);
  }
  if (countSince(userId, dailySince) >= dailyLimit) {
    throw new UploadRateLimitError("daily", dailyLimit);
  }
}
