import { connection } from "next/server";
import { getServerSettings, setServerSettings } from "@/lib/server-settings";

export async function GET() {
  await connection();
  return Response.json({ settings: getServerSettings() });
}

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const settings = setServerSettings(body);
  return Response.json({ settings });
}
