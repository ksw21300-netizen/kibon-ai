import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { toChatMessage, toSessionInfo } from "@/lib/serialize";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  await connection();
  const { id } = await params;
  const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get();
  if (!session) return Response.json({ error: "대화를 찾을 수 없습니다." }, { status: 404 });

  const rows = db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.sessionId, id))
    .orderBy(asc(schema.messages.id))
    .all();

  return Response.json({ session: toSessionInfo(session), messages: rows.map(toChatMessage) });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get();
  if (!session) return Response.json({ error: "대화를 찾을 수 없습니다." }, { status: 404 });

  let body: {
    title?: string;
    model?: string;
    system?: string;
    temperature?: number | null;
    workingDir?: string | null;
  } = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const patch: Partial<typeof schema.sessions.$inferInsert> = { updatedAt: new Date() };
  if (typeof body.title === "string" && body.title.trim()) patch.title = body.title.trim().slice(0, 60);
  if (typeof body.model === "string") patch.model = body.model;
  if (typeof body.system === "string") patch.system = body.system;
  if (typeof body.temperature === "number" && Number.isFinite(body.temperature)) patch.temperature = body.temperature;
  if (body.workingDir !== undefined) {
    patch.workingDir = typeof body.workingDir === "string" && body.workingDir.trim() ? body.workingDir.trim() : null;
  }

  db.update(schema.sessions).set(patch).where(eq(schema.sessions.id, id)).run();
  const updated = db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get()!;
  return Response.json({ session: toSessionInfo(updated) });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  db.delete(schema.sessions).where(eq(schema.sessions.id, id)).run();
  return Response.json({ ok: true });
}
