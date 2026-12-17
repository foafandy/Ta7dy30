import fs from "node:fs";
import { getCurrentUser } from "@/lib/auth";
import { getMedia, filePathFor, verifySignature } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const url = new URL(request.url);
  const exp = url.searchParams.get("exp");
  const sig = url.searchParams.get("sig");

  if (!verifySignature(id, exp, sig)) {
    return new Response("Forbidden", { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const media = getMedia(id);
  if (!media) return new Response("Not found", { status: 404 });
  if (media.user_id !== user.id && user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  let filePath: string;
  try {
    filePath = filePathFor(media.storage_key);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!fs.existsSync(filePath)) return new Response("Not found", { status: 404 });

  const buffer = fs.readFileSync(filePath);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": media.mime,
      "content-length": String(buffer.byteLength),
      "cache-control": "private, max-age=300, no-transform",
      "x-content-type-options": "nosniff",
      "content-disposition": `inline; filename="${encodeURIComponent(media.original_name ?? media.id)}"`,
    },
  });
}
