import { connection } from "next/server";
import {
  getVapidPublicKey,
  pushSubscriptionCount,
  subscribePush,
  unsubscribePush,
} from "@/lib/webpush";

export async function GET() {
  await connection();
  return Response.json({ publicKey: getVapidPublicKey(), count: pushSubscriptionCount() });
}

export async function POST(request: Request) {
  let body: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  try {
    await subscribePush(
      {
        endpoint: String(body.endpoint ?? ""),
        keys: { p256dh: String(body.keys?.p256dh ?? ""), auth: String(body.keys?.auth ?? "") },
      },
      request.headers.get("user-agent"),
    );
    return Response.json({ ok: true, count: pushSubscriptionCount() }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "구독하지 못했습니다." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  let endpoint = new URL(request.url).searchParams.get("endpoint") ?? "";
  if (!endpoint) {
    try {
      const body = (await request.json()) as { endpoint?: unknown };
      endpoint = String(body.endpoint ?? "");
    } catch {
      // no body
    }
  }
  if (!endpoint) return Response.json({ error: "endpoint가 필요합니다." }, { status: 400 });
  return Response.json({ ok: true, removed: unsubscribePush(endpoint), count: pushSubscriptionCount() });
}
