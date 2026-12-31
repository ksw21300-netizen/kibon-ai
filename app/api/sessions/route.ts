import { randomUUID } from "node:crypto";
import { desc } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { toSessionInfo } from "@/lib/serialize";

export async function GET() {
  await connection();
  const rows = db.select().from(schema.sessions).orderBy(desc(schema.sessions.updatedAt)).all();
  return Response.json({ sessions: rows.map(toSessionInfo) });
}

export async function POST(request: Request) {
  let body: { title?: string; model?: string; system?: string; temperature?: number; workingDir?: string | null } = {};
  try {
    body = await request.json();
  } catch {
    // empty body is fine
  }
  const now = new Date();
  const session = {
    id: randomUUID(),
    title: (body.title || "새 대화").trim().slice(0, 60) || "새 대화",
    model: body.model ?? "",
    system: body.system ?? "",
    temperature: typeof body.temperature === "number" ? body.temperature : null,
    hermesSessionId: null,
    workingDir: typeof body.workingDir === "string" && body.workingDir.trim() ? body.workingDir.trim() : null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(schema.sessions).values(session).run();
  return Response.json({ session: toSessionInfo(session) });
}
