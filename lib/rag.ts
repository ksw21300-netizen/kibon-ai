import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db, schema } from "./db";
import { extractText, isSupportedTextFile } from "./extract";
import type { SourceRef } from "./types";

export const KNOWLEDGE_DIR = process.env.KNOWLEDGE_DIR ?? path.join(process.cwd(), "knowledge");
const MAX_FILES = 300;
const MAX_TOTAL_CHARS = 1_500_000;

/** Split text into overlapping chunks, preferring line/space boundaries. */
export function chunkText(text: string, size = 1000, overlap = 150): string[] {
  const clean = text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!clean) return [];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const slice = clean.slice(start, end);
      const nl = slice.lastIndexOf("\n");
      if (nl > size * 0.5) {
        end = start + nl;
      } else {
        const sp = slice.lastIndexOf(" ");
        if (sp > size * 0.7) end = start + sp;
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Call an OpenAI-compatible /embeddings endpoint (works with Ollama too). */
export async function embedTexts(
  baseUrl: string,
  apiKey: string,
  model: string,
  inputs: string[],
): Promise<number[][]> {
  const out: number[][] = [];
  const url = `${baseUrl.replace(/\/+$/, "")}/embeddings`;
  const batchSize = 10; // DashScope/OpenAI-compatible embedding endpoints often cap batches at 10

  for (let i = 0; i < inputs.length; i += batchSize) {
    const batch = inputs.slice(i, i + batchSize);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey || "ollama"}`,
        },
        body: JSON.stringify({ model, input: batch }),
      });
    } catch {
      throw new Error("임베딩 서버에 연결할 수 없습니다. 서버 주소를 확인하세요.");
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 404 || /not found|does not exist/i.test(body)) {
        throw new Error(
          `임베딩 모델 '${model}'을(를) 찾을 수 없습니다. Ollama라면 터미널에서 ` +
            `\`ollama pull ${model}\` 를 먼저 실행하세요.`,
        );
      }
      if (res.status === 401) throw new Error("임베딩 API 키가 올바르지 않습니다.");
      throw new Error(`임베딩 요청 실패 (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as { data?: { embedding: number[]; index?: number }[] };
    const items = [...(data.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (items.length !== batch.length) throw new Error("임베딩 응답 형식이 올바르지 않습니다.");
    for (const item of items) out.push(item.embedding);
  }
  return out;
}

function listKnowledgeFiles(): string[] {
  if (!fs.existsSync(KNOWLEDGE_DIR)) return [];
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (isSupportedTextFile(full)) {
        found.push(full);
      }
      if (found.length >= MAX_FILES) return;
    }
  };
  walk(KNOWLEDGE_DIR);
  return found.sort();
}

export type KnowledgeStatus = {
  dir: string;
  filesOnDisk: number;
  indexedFiles: number;
  chunks: number;
  indexedAt: string | null;
  model: string | null;
};

export function knowledgeStatus(): KnowledgeStatus {
  const files = listKnowledgeFiles();
  const row = db
    .select({
      chunks: sql<number>`count(*)`,
      files: sql<number>`count(distinct ${schema.chunks.file})`,
      ts: sql<number | null>`max(${schema.chunks.createdAt})`,
      model: sql<string | null>`max(${schema.chunks.model})`,
    })
    .from(schema.chunks)
    .get();

  return {
    dir: KNOWLEDGE_DIR,
    filesOnDisk: files.length,
    indexedFiles: Number(row?.files ?? 0),
    chunks: Number(row?.chunks ?? 0),
    indexedAt: row?.ts ? new Date(Number(row.ts)).toISOString() : null,
    model: row?.model ?? null,
  };
}

export async function indexKnowledge(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<KnowledgeStatus> {
  const files = listKnowledgeFiles();
  const records: { file: string; chunkIndex: number; content: string }[] = [];
  let totalChars = 0;

  for (const full of files) {
    if (totalChars >= MAX_TOTAL_CHARS) break;
    const rel = path.relative(KNOWLEDGE_DIR, full);
    try {
      const stat = fs.statSync(full);
      if (stat.size > 10_000_000) continue;
      const text = await extractText(full, fs.readFileSync(full));
      const pieces = chunkText(text);
      for (let i = 0; i < pieces.length; i++) {
        records.push({ file: rel, chunkIndex: i, content: pieces[i] });
        totalChars += pieces[i].length;
        if (totalChars >= MAX_TOTAL_CHARS) break;
      }
    } catch (error) {
      console.warn(`[knowledge] skip ${rel}:`, error instanceof Error ? error.message : error);
    }
  }

  const vectors = records.length
    ? await embedTexts(
        opts.baseUrl,
        opts.apiKey,
        opts.model,
        records.map((r) => r.content.replace(/\s+/g, " ").slice(0, 4000)),
      )
    : [];

  const now = new Date();
  db.transaction((tx) => {
    tx.delete(schema.chunks).run();
    for (let i = 0; i < records.length; i++) {
      tx.insert(schema.chunks)
        .values({
          file: records[i].file,
          chunkIndex: records[i].chunkIndex,
          content: records[i].content,
          embedding: JSON.stringify(vectors[i] ?? []),
          model: opts.model,
          createdAt: now,
        })
        .run();
    }
  });

  return knowledgeStatus();
}

export async function searchKnowledge(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  query: string;
  topK?: number;
}): Promise<{ content: string; source: SourceRef }[]> {
  const rows = db.select().from(schema.chunks).all();
  if (!rows.length) return [];

  const [queryVector] = await embedTexts(opts.baseUrl, opts.apiKey, opts.model, [opts.query]);
  const scored = rows
    .filter((row) => row.model === opts.model)
    .map((row) => {
      let vector: number[] = [];
      try {
        vector = JSON.parse(row.embedding) as number[];
      } catch {
        // ignore broken row
      }
      return { row, score: cosineSimilarity(queryVector, vector) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.topK ?? 4);

  return scored
    .filter((s) => s.score > 0.25)
    .map((s) => ({
      content: s.row.content,
      source: {
        file: s.row.file,
        score: Number(s.score.toFixed(3)),
        preview: s.row.content.slice(0, 240),
      },
    }));
}
