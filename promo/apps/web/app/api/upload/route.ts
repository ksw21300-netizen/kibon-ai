import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { bad, errorResponse, ok } from "@/lib/api";
import { MEDIA_DIR } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return bad("파일이 없습니다.");
    if (!file.type.startsWith("image/")) return bad("이미지 파일만 업로드할 수 있습니다.");
    if (file.size > 15 * 1024 * 1024) return bad("이미지는 15MB 이하만 가능합니다.");
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const ext = (path.extname(file.name) || ".png").toLowerCase().replace(/[^a-z0-9.]/g, "");
    const safeExt = [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext) ? ext : ".png";
    const name = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${safeExt}`;
    fs.writeFileSync(path.join(MEDIA_DIR, name), Buffer.from(await file.arrayBuffer()));
    return ok({ url: `/api/media/${name}` });
  } catch (e) {
    return errorResponse(e);
  }
}
