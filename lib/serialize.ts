import type { schema } from "./db";
import type { ChatMessage, MessageMeta, SessionInfo } from "./types";

export function toSessionInfo(row: typeof schema.sessions.$inferSelect): SessionInfo {
  return {
    id: row.id,
    title: row.title,
    model: row.model,
    system: row.system,
    temperature: row.temperature ?? null,
    workingDir: row.workingDir ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function parseMeta(raw: string | null | undefined): MessageMeta | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MessageMeta;
  } catch {
    return null;
  }
}

export function toChatMessage(row: typeof schema.messages.$inferSelect): ChatMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    model: row.model,
    meta: parseMeta(row.meta),
    createdAt: row.createdAt.toISOString(),
  };
}
