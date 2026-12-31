import { NextRequest } from "next/server";
import { bad, ok, readJson, requestClient } from "@/lib/api";
import { CLIENT_COOKIE } from "@/lib/context";
import { listClients } from "@/lib/store";

export async function POST(req: NextRequest) {
  const body = await readJson<{ clientId?: string }>(req);
  const clients = listClients();
  const target = clients.find((c) => c.id === body.clientId);
  if (!target) return bad("고객사를 찾을 수 없습니다.", 404);
  const res = ok({ ok: true, clientId: target.id });
  res.cookies.set(CLIENT_COOKIE, target.id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return res;
}

export async function GET(req: NextRequest) {
  const client = await requestClient(req);
  return ok({ client });
}
