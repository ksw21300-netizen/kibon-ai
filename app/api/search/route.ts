import { desc, inArray, like } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { toSessionInfo } from "@/lib/serialize";
import type { SessionInfo } from "@/lib/types";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return Response.json({ results: [] });

  const pattern = `%${q}%`;
  const results: { session: SessionInfo; snippet: string }[] = [];
  const seen = new Set<string>();

  const titleMatches = db
    .select()
    .from(schema.sessions)
    .where(like(schema.sessions.title, pattern))
    .orderBy(desc(schema.sessions.updatedAt))
    .limit(10)
    .all();
  for (const row of titleMatches) {
    seen.add(row.id);
    results.push({ session: toSessionInfo(row), snippet: row.title });
  }

  const messageMatches = db
    .select({ sessionId: schema.messages.sessionId, content: schema.messages.content })
    .from(schema.messages)
    .where(like(schema.messages.content, pattern))
    .orderBy(desc(schema.messages.id))
    .limit(60)
    .all();

  const sessionIds: string[] = [];
  for (const m of messageMatches) {
    if (!seen.has(m.sessionId) && !sessionIds.includes(m.sessionId)) sessionIds.push(m.sessionId);
  }

  if (sessionIds.length) {
    const sessions = db
      .select()
      .from(schema.sessions)
      .where(inArray(schema.sessions.id, sessionIds))
      .all();
    const byId = new Map(sessions.map((s) => [s.id, s]));
    for (const sid of sessionIds) {
      const session = byId.get(sid);
      if (!session) continue;
      const match = messageMatches.find((m) => m.sessionId === sid);
      if (!match) continue;
      seen.add(sid);
      results.push({ session: toSessionInfo(session), snippet: makeSnippet(match.content, q) });
      if (results.length >= 15) break;
    }
  }

  return Response.json({ results });
}

function makeSnippet(content: string, query: string): string {
  const clean = content.replace(/\s+/g, " ").trim();
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return clean.slice(0, 120);
  const start = Math.max(0, idx - 50);
  const end = Math.min(clean.length, idx + query.length + 90);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}
