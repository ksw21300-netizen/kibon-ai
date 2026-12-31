import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractText, isImageFile } from "@/lib/extract";

export const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
const MAX_FILE_SIZE = 15_000_000;
const MAX_TEXT_CHARS = 200_000;

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "파일을 읽지 못했습니다." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "파일이 없습니다." }, { status: 400 });
  if (file.size > MAX_FILE_SIZE) {
    return Response.json({ error: "파일이 너무 큽니다 (최대 15MB)." }, { status: 400 });
  }

  const filename = file.name || "file";
  const buffer = Buffer.from(await file.arrayBuffer());

  if (isImageFile(filename)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const ext = path.extname(filename).toLowerCase() || ".png";
    const storedName = `${randomUUID()}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, storedName), buffer);
    return Response.json({ kind: "image", name: filename, url: `/api/uploads/${storedName}` });
  }

  try {
    const text = await extractText(filename, buffer);
    if (!text.trim()) {
      return Response.json({ error: `'${filename}' 에서 텍스트를 찾지 못했습니다.` }, { status: 400 });
    }
    const truncated = text.length > MAX_TEXT_CHARS;
    return Response.json({
      kind: "text",
      name: filename,
      text: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
      truncated,
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "파일을 해석하지 못했습니다." },
      { status: 400 },
    );
  }
}
