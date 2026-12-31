import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractText, isImageFile } from "./extract";

export const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
export const MAX_ATTACHMENT_SIZE = 50_000_000;
export const MAX_ATTACHMENT_TEXT_CHARS = 200_000;

export type SavedAttachment =
  | {
      kind: "image";
      name: string;
      url: string;
      size: number;
    }
  | {
      kind: "text";
      name: string;
      text: string;
      preview: string;
      truncated: boolean;
      size: number;
    };

/** Validate, store and (for documents) extract text from an uploaded file. */
export async function saveAttachment(file: File): Promise<SavedAttachment> {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    const mb = Math.round(MAX_ATTACHMENT_SIZE / 1_000_000);
    throw new Error(`파일이 너무 큽니다 (최대 ${mb}MB).`);
  }
  const filename = file.name || "file";
  const buffer = Buffer.from(await file.arrayBuffer());

  if (isImageFile(filename)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const rawExt = path.extname(filename).toLowerCase() || ".png";
    const ext = /^\.(png|jpe?g|webp|gif|bmp)$/.test(rawExt) ? rawExt : ".png";
    const storedName = `${randomUUID()}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, storedName), buffer);
    return { kind: "image", name: filename, url: `/api/uploads/${storedName}`, size: file.size };
  }

  const text = await extractText(filename, buffer);
  if (!text.trim()) {
    throw new Error(`'${filename}' 에서 텍스트를 찾지 못했습니다.`);
  }
  const truncated = text.length > MAX_ATTACHMENT_TEXT_CHARS;
  const clipped = truncated ? text.slice(0, MAX_ATTACHMENT_TEXT_CHARS) : text;
  return {
    kind: "text",
    name: filename,
    text: clipped,
    preview: clipped.slice(0, 1200),
    truncated,
    size: file.size,
  };
}
