import { desc, inArray, like } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { toSessionInfo } from "@/lib/serialize";
import type { SessionInfo } from "@/lib/types";
import { searchMessagesSemantic } from "@/lib/memory";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return Response.json({ results: [] });

  const pattern = `%${q}%`;
  const results: { session: SessionInfo; snippet: string; semantic?: boolean; similarity?: number; match?: "keyword" | "semantic" }[] = [];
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
      results.push({ session: toSessionInfo(session), snippet: makeSnippet(match.content, q), match: "keyword" });
      if (results.length >= 15) break;
    }
  }

  let semanticUsed = false;
  try {
    const hits = await searchMessagesSemantic(q, 6);
    semanticUsed = hits.length > 0;
    const semanticIds = hits.map((h) => h.sessionId).filter((sid) => !seen.has(sid));
    if (semanticIds.length && results.length < 20) {
      const sessions = db
        .select()
        .from(schema.sessions)
        .where(inArray(schema.sessions.id, semanticIds))
        .all();
      const byId = new Map(sessions.map((s) => [s.id, s]));
      for (const hit of hits) {
        if (seen.has(hit.sessionId)) continue;
        const session = byId.get(hit.sessionId);
        if (!session) continue;
        seen.add(hit.sessionId);
        const clean = hit.content.replace(/\s+/g, " ").trim();
        results.push({
          session: toSessionInfo(session),
          snippet: `의미상 유사: ${clean.slice(0, 130)}${clean.length > 130 ? "…" : ""}`,
          semantic: true,
          similarity: hit.score,
          match: "semantic",
        });
        if (results.length >= 20) break;
      }
    }
  } catch {
    // semantic search is best-effort; keyword search always works
  }

  return Response.json({ results, semantic: semanticUsed });
}

function makeSnippet(content: string, query: string): string {
  const clean = content.replace(/\s+/g, " ").trim();
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return clean.slice(0, 120);
  const start = Math.max(0, idx - 50);
  const end = Math.min(clean.length, idx + query.length + 90);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}
