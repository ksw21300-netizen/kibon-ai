import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { MEDIA_DIR } from "@/lib/db";

function contentType(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".png") return "image/png";
  return "application/octet-stream";
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const safe = path.basename(name);
  const file = path.join(MEDIA_DIR, safe);
  if (!fs.existsSync(file)) return new Response("Not found", { status: 404 });
  const buf = fs.readFileSync(file);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": contentType(safe),
      "cache-control": "public, max-age=3600",
    },
  });
}
