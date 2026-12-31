import { randomUUID } from "node:crypto";
import { desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { cosineSimilarity, embedTexts } from "./rag";
import { DEFAULT_EMBEDDING_MODEL } from "./types";

export type MemoryScope = "global" | "session" | "project";

export type MemoryInfo = {
  id: string;
  scope: MemoryScope;
  scopeKey: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export function memoryEmbeddingConfig() {
  return {
    baseUrl: (process.env.KIBON_EMBED_BASE_URL || process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, ""),
    apiKey: process.env.KIBON_EMBED_API_KEY || "ollama",
    model: process.env.KIBON_EMBED_MODEL || DEFAULT_EMBEDDING_MODEL,
  };
}

function toMemoryInfo(row: typeof schema.memories.$inferSelect): MemoryInfo {
  return {
    id: row.id,
    scope: (row.scope as MemoryScope) || "global",
    scopeKey: row.scopeKey,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function listMemories(): MemoryInfo[] {
  return db
    .select()
    .from(schema.memories)
    .orderBy(desc(schema.memories.updatedAt))
    .all()
    .map(toMemoryInfo);
}

export function addMemory(input: { scope?: unknown; scopeKey?: unknown; content?: unknown }): MemoryInfo {
  const scopeInput = String(input.scope ?? "global");
  const scope: MemoryScope = scopeInput === "session" || scopeInput === "project" ? scopeInput : "global";
  const content = String(input.content ?? "").trim();
  if (!content) throw new Error("메모리 내용을 입력하세요.");
  if (content.length > 3000) throw new Error("메모리는 3000자 이하로 입력하세요.");
  const scopeKey = scope === "global" ? "" : String(input.scopeKey ?? "").trim();
  if (scope !== "global" && !scopeKey) {
    throw new Error(scope === "session" ? "대화를 먼저 선택하세요." : "작업 폴더를 먼저 선택하세요.");
  }
  const now = new Date();
  const row = {
    id: randomUUID(),
    scope,
    scopeKey,
    content,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(schema.memories).values(row).run();
  return toMemoryInfo(row);
}

export function deleteMemory(id: string): boolean {
  const existing = db.select().from(schema.memories).where(eq(schema.memories.id, id)).get();
  if (!existing) return false;
  db.delete(schema.memories).where(eq(schema.memories.id, id)).run();
  return true;
}

/** Build the prompt block for global + current session + current working folder memories. */
export function buildMemoriesPrompt(opts: { sessionId?: string | null; workingDir?: string | null }): string {
  const all = db.select().from(schema.memories).orderBy(desc(schema.memories.updatedAt)).all();
  const selected = all.filter((m) => {
    if (m.scope === "global") return true;
    if (m.scope === "session") return Boolean(opts.sessionId && m.scopeKey === opts.sessionId);
    if (m.scope === "project") {
      return Boolean(
        opts.workingDir &&
          (m.scopeKey === opts.workingDir || m.scopeKey.replace(/\/+$/, "") === opts.workingDir.replace(/\/+$/, "")),
      );
    }
    return false;
  });
  if (!selected.length) return "";
  const lines: string[] = [];
  let length = 0;
  for (const m of selected) {
    const line = `- ${m.content.replace(/\s+/g, " ").trim()}`;
    if (length + line.length > 4000) break;
    lines.push(line);
    length += line.length;
  }
  return lines.length
    ? `[사용자가 저장한 메모리 — 답변 시 참고하세요]\n${lines.join("\n")}`
    : "";
}

export type MemoryIndexStats = {
  baseUrl: string;
  model: string;
  totalMessages: number;
  embeddedMessages: number;
  memories: number;
  indexedNow: number;
  error?: string;
};

export function memoryStatus(): MemoryIndexStats {
  const cfg = memoryEmbeddingConfig();
  const totalMessages = db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .all().length;
  const embedded = db
    .select({ id: schema.messageEmbeddings.id })
    .from(schema.messageEmbeddings)
    .all().length;
  const memories = db.select({ id: schema.memories.id }).from(schema.memories).all().length;
  return {
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    totalMessages,
    embeddedMessages: Math.min(embedded, totalMessages),
    memories,
    indexedNow: 0,
  };
}

/** Embed chat messages that don't have an embedding yet. Optionally restrict to one session. */
export async function indexMessageEmbeddings(opts?: {
  sessionId?: string | null;
  force?: boolean;
  limit?: number;
}): Promise<MemoryIndexStats> {
  const cfg = memoryEmbeddingConfig();
  const all = opts?.sessionId
    ? db.select().from(schema.messages).where(eq(schema.messages.sessionId, opts.sessionId)).orderBy(schema.messages.id).all()
    : db.select().from(schema.messages).orderBy(schema.messages.id).all();
  const existing = new Set(
    db
      .select({ messageId: schema.messageEmbeddings.messageId })
      .from(schema.messageEmbeddings)
      .all()
      .map((r) => r.messageId),
  );
  let candidates = all.filter((m) => m.content.trim().length > 0 && (opts?.force || !existing.has(m.id)));
  if (typeof opts?.limit === "number") candidates = candidates.slice(0, Math.max(0, opts.limit));

  let indexedNow = 0;
  try {
    const batchSize = 10;
    for (let i = 0; i < candidates.length; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const inputs = batch.map((m) => m.content.replace(/\s+/g, " ").slice(0, 6000));
      const vectors = await embedTexts(cfg.baseUrl, cfg.apiKey, cfg.model, inputs);
      const now = new Date();
      for (let j = 0; j < batch.length; j++) {
        const m = batch[j];
        db.delete(schema.messageEmbeddings).where(eq(schema.messageEmbeddings.messageId, m.id)).run();
        db.insert(schema.messageEmbeddings)
          .values({
            messageId: m.id,
            sessionId: m.sessionId,
            embedding: JSON.stringify(vectors[j] ?? []),
            model: cfg.model,
            createdAt: now,
          })
          .run();
        indexedNow += 1;
      }
    }
  } catch (error) {
    const after = memoryStatus();
    return {
      ...after,
      indexedNow,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const after = memoryStatus();
  return { ...after, indexedNow };
}

export type SemanticChatHit = {
  sessionId: string;
  messageId: number;
  content: string;
  score: number;
};

/** Embed the query and find the most similar chat messages (one best hit per session). */
export async function searchMessagesSemantic(query: string, topK = 8): Promise<SemanticChatHit[]> {
  const cfg = memoryEmbeddingConfig();
  const stats = memoryStatus();
  if (stats.totalMessages > 0 && stats.embeddedMessages < stats.totalMessages) {
    await indexMessageEmbeddings({ limit: 120 }).catch(() => undefined);
  }
  const rows = db.select().from(schema.messageEmbeddings).all();
  if (!rows.length) return [];
  const [queryVector] = await embedTexts(cfg.baseUrl, cfg.apiKey, cfg.model, [query.slice(0, 4000)]);
  const messageIds = rows.map((r) => r.messageId);
  const messages = messageIds.length
    ? db.select().from(schema.messages).where(inArray(schema.messages.id, messageIds)).all()
    : [];
  const byId = new Map(messages.map((m) => [m.id, m]));
  const bestBySession = new Map<string, SemanticChatHit>();
  for (const row of rows) {
    if (row.model !== cfg.model) continue;
    const message = byId.get(row.messageId);
    if (!message) continue;
    let vector: number[] = [];
    try {
      vector = JSON.parse(row.embedding) as number[];
    } catch {
      continue;
    }
    const score = cosineSimilarity(queryVector, vector);
    if (score < 0.3) continue;
    const prev = bestBySession.get(row.sessionId);
    if (!prev || score > prev.score) {
      bestBySession.set(row.sessionId, {
        sessionId: row.sessionId,
        messageId: row.messageId,
        content: message.content,
        score: Number(score.toFixed(3)),
      });
    }
  }
  return [...bestBySession.values()].sort((a, b) => b.score - a.score).slice(0, topK);
}

/** Remove embeddings that no longer have a session/message (defensive cleanup). */
export function countOrphanEmbeddings(): number {
  const rows = db
    .select({ id: schema.messageEmbeddings.id, sessionId: schema.messageEmbeddings.sessionId })
    .from(schema.messageEmbeddings)
    .leftJoin(schema.messages, eq(schema.messages.id, schema.messageEmbeddings.messageId))
    .where(isNull(schema.messages.id))
    .all();
  return rows.length;
}
