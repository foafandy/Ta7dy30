import "server-only";
import sharp from "sharp";

export type PerceptualHash = { hash: string; bits: number };

/**
 * Difference hash (dHash) over a 9x8 grayscale version of the image.
 * 64 bits, stored as 16 hex characters. It is stable against re-encoding and
 * small resizes, which is exactly what duplicate upload detection needs.
 */
export async function computePerceptualHash(buffer: Buffer): Promise<PerceptualHash | null> {
  try {
    const { data } = await sharp(buffer, { limitInputPixels: 50_000_000 })
      .rotate()
      .grayscale()
      .resize(9, 8, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (data.length < 72) return null;
    let bits = "";
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const left = data[y * 9 + x];
        const right = data[y * 9 + x + 1];
        bits += left > right ? "1" : "0";
      }
    }
    let hex = "";
    for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return { hash: hex, bits: 64 };
  } catch {
    return null;
  }
}

export function hammingDistance(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return Number.MAX_SAFE_INTEGER;
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) distance += 1;
  }
  return distance;
}

/** Low-entropy hashes (flat or blown-out images) are unreliable for matching. */
export function hashEntropy(hex: string) {
  let count = 0;
  for (const c of hexToBinary(hex)) if (c === "1") count += 1;
  return count;
}

export function isReliableHash(hex: string) {
  if (!hex || hex.length !== 16) return false;
  const ones = hashEntropy(hex);
  return ones >= 6 && ones <= 58;
}

export function hexToBinary(hex: string) {
  return hex
    .split("")
    .map((c) => parseInt(c, 16).toString(2).padStart(4, "0"))
    .join("");
}
