import fs from "node:fs";
import path from "node:path";

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");

function mimeForFile(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".bmp") return "image/bmp";
  return "image/jpeg";
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const safe = path.basename(name);
  if (!/^[A-Za-z0-9._-]+$/.test(safe)) {
    return Response.json({ error: "잘못된 파일 이름입니다." }, { status: 400 });
  }
  const full = path.join(UPLOADS_DIR, safe);
  if (!fs.existsSync(full)) return Response.json({ error: "파일이 없습니다." }, { status: 404 });

  const data = fs.readFileSync(full);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mimeForFile(safe),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
