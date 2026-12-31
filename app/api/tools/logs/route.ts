import { connection } from "next/server";
import { clearToolLogs, listToolLogs } from "@/lib/tool-logs";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("sessionId") || null;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  return Response.json({ logs: listToolLogs({ sessionId, limit: Number.isFinite(limit) ? limit : 50 }) });
}

export async function DELETE(request: Request) {
  await connection();
  const url = new URL(request.url);
  if (url.searchParams.get("all") !== "1") {
    return Response.json({ error: "all=1 이 필요합니다." }, { status: 400 });
  }
  clearToolLogs();
  return Response.json({ ok: true });
}
