import { sendPushToAll } from "@/lib/webpush";

export async function POST() {
  const result = await sendPushToAll({
    title: "Kibon Chat",
    body: "🔔 푸시 알림 테스트입니다.",
    url: "/",
  });
  return Response.json(result);
}
