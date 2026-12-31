import path from "node:path";
import mammoth from "mammoth";
import JSZip from "jszip";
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
  return TEXT_EXTENSIONS.has(ext) || ext === ".pdf" || ext === ".docx" || ext === ".xlsx";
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

  if (ext === ".xlsx") {
    return normalize(await extractXlsx(buffer));
  }

  const text = normalize(buffer.toString("utf8"));
  if (TEXT_EXTENSIONS.has(ext) || ext === "") {
    if (ext === "" && !looksLikeText(text)) throw new Error("텍스트로 읽을 수 없는 파일입니다.");
    return text;
  }
  if (!looksLikeText(text)) throw new Error(`${ext} 형식은 지원하지 않습니다.`);
  return text;
}

/** Extract cell text from an .xlsx workbook (shared strings + every sheet, tab-separated). */
async function extractXlsx(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const sharedFile = zip.file("xl/sharedStrings.xml");
  const shared: string[] = [];
  if (sharedFile) {
    const xml = await sharedFile.async("string");
    for (const si of xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) {
      const texts = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
      shared.push(texts.join(""));
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const sections: string[] = [];
  for (const name of sheetFiles) {
    const xml = await zip.file(name)?.async("string");
    if (!xml) continue;
    const rows: string[] = [];
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const cell of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cell[1];
        const inner = cell[2];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? "";
        const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
        if (type === "s") {
          cells.push(shared[Number(value)] ?? "");
        } else if (type === "inlineStr") {
          const texts = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
          cells.push(texts.join(""));
        } else if (type === "b") {
          cells.push(value === "1" ? "TRUE" : "FALSE");
        } else {
          cells.push(decodeXml(value));
        }
      }
      if (cells.some((c) => c.trim())) rows.push(cells.join("\t").replace(/\t+$/g, ""));
    }
    if (rows.length) sections.push(`[${name.replace(/^xl\/worksheets\//, "")}]\n${rows.join("\n")}`);
  }
  if (!sections.length) throw new Error("스프레드시트에서 내용을 찾지 못했습니다.");
  return sections.join("\n\n");
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}

function normalize(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
}
