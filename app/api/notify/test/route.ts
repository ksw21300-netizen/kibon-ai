import { sendTestNotification } from "@/lib/notify";

export async function POST(request: Request) {
  let channel: "all" | "telegram" | "slack" | "push" = "all";
  try {
    const body = (await request.json()) as { channel?: unknown };
    if (body.channel === "telegram" || body.channel === "slack" || body.channel === "push") {
      channel = body.channel;
    }
  } catch {
    // empty body -> all
  }
  const results = await sendTestNotification(channel);
  return Response.json({ results });
}
