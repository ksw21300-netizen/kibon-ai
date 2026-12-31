import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getServerSettings } from "./server-settings";

export const READ_ONLY_TOOLS = new Set(["get_current_time", "calculate", "read_file", "list_directory"]);

export function needsToolApproval(toolName: string): boolean {
  return !READ_ONLY_TOOLS.has(toolName);
}

export type ApprovalRow = typeof schema.approvals.$inferSelect;

export function createApproval(input: {
  sessionId?: string | null;
  toolName: string;
  args?: unknown;
}): ApprovalRow {
  const row: ApprovalRow = {
    id: randomUUID(),
    sessionId: input.sessionId ?? null,
    toolName: input.toolName,
    args: typeof input.args === "string" ? input.args : JSON.stringify(input.args ?? {}),
    status: "pending",
    createdAt: new Date(),
    decidedAt: null,
  };
  db.insert(schema.approvals).values(row).run();
  return row;
}

export function getApproval(id: string): ApprovalRow | undefined {
  return db.select().from(schema.approvals).where(eq(schema.approvals.id, id)).get();
}

export function decideApproval(id: string, decision: "approved" | "rejected"): ApprovalRow | null {
  const existing = getApproval(id);
  if (!existing) return null;
  if (existing.status === "pending") {
    db.update(schema.approvals)
      .set({ status: decision, decidedAt: new Date() })
      .where(eq(schema.approvals.id, id))
      .run();
  }
  return getApproval(id) ?? null;
}

export function listApprovals(opts?: { status?: string; limit?: number }): ApprovalRow[] {
  const limit = Math.min(100, Math.max(1, Math.round(opts?.limit ?? 20)));
  const status = opts?.status;
  if (status) {
    return db
      .select()
      .from(schema.approvals)
      .where(eq(schema.approvals.status, status))
      .orderBy(desc(schema.approvals.createdAt))
      .limit(limit)
      .all();
  }
  return db.select().from(schema.approvals).orderBy(desc(schema.approvals.createdAt)).limit(limit).all();
}

/** Wait for a pending approval decision. Returns false when rejected, timed out or aborted. */
export async function waitForApproval(
  id: string,
  signal?: AbortSignal,
  timeoutMs = 180_000,
): Promise<boolean> {
  const started = Date.now();
  for (;;) {
    const row = getApproval(id);
    if (!row) return false;
    if (row.status === "approved") return true;
    if (row.status === "rejected") return false;
    if (signal?.aborted) {
      decideApproval(id, "rejected");
      return false;
    }
    if (Date.now() - started > timeoutMs) {
      decideApproval(id, "rejected");
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

/** Gate a tool call behind safe-mode approval. Returns {approved, approvalId}. */
export async function gateToolExecution(input: {
  sessionId?: string | null;
  toolName: string;
  args?: unknown;
  signal?: AbortSignal;
}): Promise<{ approved: boolean; approvalId: string | null }> {
  if (!needsToolApproval(input.toolName)) return { approved: true, approvalId: null };
  if (!getServerSettings().safetyMode) return { approved: true, approvalId: null };
  const row = createApproval(input);
  const approved = await waitForApproval(row.id, input.signal);
  return { approved, approvalId: row.id };
}

export function pendingApprovalCount(): number {
  const rows = db
    .select({ id: schema.approvals.id })
    .from(schema.approvals)
    .where(and(eq(schema.approvals.status, "pending")))
    .all();
  return rows.length;
}
