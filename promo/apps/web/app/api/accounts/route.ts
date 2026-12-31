import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { addActivity, upsertAccount } from "@/lib/store";
import { PRIMARY_CHANNELS, channelName } from "@/lib/channels";
import type { ChannelAccount, ChannelId } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const client = await requestClient(req);
    const body = await readJson<{
      channel?: ChannelId;
      handle?: string;
      status?: ChannelAccount["status"];
      config?: Record<string, string>;
    }>(req);
    if (!body.channel || !PRIMARY_CHANNELS.includes(body.channel)) return bad("채널이 올바르지 않습니다.");
    const config: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.config ?? {})) {
      if (typeof v === "string") config[k] = v.trim();
    }
    let status = body.status ?? "demo";
    const ready =
      (body.channel === "instagram" && config.ig_user_id && config.access_token) ||
      (body.channel === "threads" && config.threads_user_id && config.access_token) ||
      (body.channel === "naver-blog" && config.blog_id) ||
      (body.channel === "naver-cafe" && config.cafe_id && config.menu_id && config.menu_name);
    if (ready && status === "demo") status = "connected";
    if (!ready && status === "connected") status = "demo";
    const account = upsertAccount(client.id, body.channel, { handle: body.handle ?? "", status, config });
    addActivity(client.id, "account", `${channelName(body.channel)} 계정 설정 저장 (${status})`, { channel: body.channel });
    return ok({ account });
  } catch (e) {
    return errorResponse(e);
  }
}
