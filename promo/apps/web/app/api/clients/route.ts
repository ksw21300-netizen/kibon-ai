import { NextRequest } from "next/server";
import { bad, ok, readJson, requestClient } from "@/lib/api";
import { createClient, listClients } from "@/lib/store";
import { CLIENT_COOKIE } from "@/lib/context";

export async function POST(req: NextRequest) {
  const body = await readJson<{
    name?: string;
    industry?: string;
    region?: string;
    website?: string;
    description?: string;
    brandTone?: string;
    targetAudience?: string;
  }>(req);
  if (!body.name?.trim()) return bad("고객사 이름을 입력하세요.");
  const client = createClient({
    name: body.name.trim(),
    industry: body.industry ?? "",
    region: body.region ?? "",
    website: body.website ?? "",
    description: body.description ?? "",
    brandTone: body.brandTone ?? "",
    targetAudience: body.targetAudience ?? "",
  });
  const res = ok({ client }, 201);
  res.cookies.set(CLIENT_COOKIE, client.id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return res;
}

export async function GET() {
  return ok({ clients: listClients() });
}
