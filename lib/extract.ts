import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".mdx",
  ".json",
  ".jsonl",
  ".csv",
  ".tsv",
  ".yml",
  ".yaml",
  ".xml",
  ".html",
  ".htm",
  ".css",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cpp",
  ".cs",
  ".sh",
  ".zsh",
  ".sql",
  ".toml",
  ".ini",
  ".log",
  ".srt",
  ".vtt",
]);

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);

export function isImageFile(filename: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(filename).toLowerCase());
}

export function isSupportedTextFile(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || ext === ".pdf" || ext === ".docx";
}

function looksLikeText(text: string): boolean {
  const sample = text.slice(0, 2000);
  if (!sample) return true;
  let control = 0;
  for (const ch of sample) {
    const code = ch.charCodeAt(0);
    if (code === 0 || (code < 9 && code > 13)) control++;
  }
  return control / sample.length < 0.05;
}

/** Extract plain text from a text/code/pdf/docx file buffer. */
export async function extractText(filename: string, buffer: Buffer): Promise<string> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === ".pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return normalize(result.text);
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  if (ext === ".docx") {
    const result = await mammoth.extractRawText({ buffer });
    return normalize(result.value);
  }

  const text = normalize(buffer.toString("utf8"));
  if (TEXT_EXTENSIONS.has(ext) || ext === "") {
    if (ext === "" && !looksLikeText(text)) throw new Error("텍스트로 읽을 수 없는 파일입니다.");
    return text;
  }
  if (!looksLikeText(text)) throw new Error(`${ext} 형식은 지원하지 않습니다.`);
  return text;
}

function normalize(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
}
