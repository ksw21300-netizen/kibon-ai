import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";

export type ToolLogInput = {
  sessionId?: string | null;
  toolName: string;
  args?: unknown;
  result?: string;
  approved?: boolean;
  source?: string;
};

export function logToolRun(input: ToolLogInput): void {
  try {
    const argsText =
      typeof input.args === "string"
        ? input.args
        : JSON.stringify(input.args ?? {}).slice(0, 8000);
    db.insert(schema.toolLogs)
      .values({
        sessionId: input.sessionId ?? null,
        toolName: input.toolName,
        args: argsText || "{}",
        result: String(input.result ?? "").slice(0, 20_000),
        approved: input.approved !== false,
        source: input.source || "chat",
        createdAt: new Date(),
      })
      .run();
  } catch (error) {
    console.warn("[tools] failed to log:", error instanceof Error ? error.message : error);
  }
}

export type ToolLogInfo = {
  id: number;
  sessionId: string | null;
  toolName: string;
  args: string;
  result: string;
  approved: boolean;
  source: string;
  createdAt: string;
};

export function listToolLogs(opts?: { sessionId?: string | null; limit?: number }): ToolLogInfo[] {
  const limit = Math.min(200, Math.max(1, Math.round(opts?.limit ?? 50)));
  const query = db.select().from(schema.toolLogs);
  const rows = opts?.sessionId
    ? query.where(eq(schema.toolLogs.sessionId, opts.sessionId)).orderBy(desc(schema.toolLogs.id)).limit(limit).all()
    : query.orderBy(desc(schema.toolLogs.id)).limit(limit).all();
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.sessionId,
    toolName: r.toolName,
    args: r.args,
    result: r.result,
    approved: r.approved,
    source: r.source,
    createdAt: r.createdAt.toISOString(),
  }));
}

export function clearToolLogs(): void {
  db.delete(schema.toolLogs).run();
}
