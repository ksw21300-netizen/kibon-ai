import { connection } from "next/server";
import { createApproval, listApprovals } from "@/lib/approvals";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || undefined;
  const approvals = listApprovals({ status }).map((a) => ({
    ...a,
    createdAt: a.createdAt.toISOString(),
    decidedAt: a.decidedAt ? a.decidedAt.toISOString() : null,
  }));
  return Response.json({ approvals });
}

export async function POST(request: Request) {
  let body: { sessionId?: unknown; toolName?: unknown; args?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const toolName = String(body.toolName ?? "").trim();
  if (!toolName) return Response.json({ error: "도구 이름이 없습니다." }, { status: 400 });
  const row = createApproval({
    sessionId: typeof body.sessionId === "string" ? body.sessionId : null,
    toolName,
    args: body.args ?? {},
  });
  return Response.json({ approval: row }, { status: 201 });
}
