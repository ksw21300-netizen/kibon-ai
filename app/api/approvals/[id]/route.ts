import { connection } from "next/server";
import { decideApproval, getApproval } from "@/lib/approvals";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  await connection();
  const { id } = await params;
  const row = getApproval(id);
  if (!row) return Response.json({ error: "승인 요청을 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ approval: row });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  let body: { decision?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const decision = body.decision === "approved" ? "approved" : body.decision === "rejected" ? "rejected" : null;
  if (!decision) return Response.json({ error: "decision은 approved 또는 rejected여야 합니다." }, { status: 400 });
  const row = decideApproval(id, decision);
  if (!row) return Response.json({ error: "승인 요청을 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ approval: row });
}
