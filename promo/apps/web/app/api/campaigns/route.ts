import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { addActivity, createCampaign, getAsset } from "@/lib/store";
import { buildInitialPlan, clusterKeywords } from "@/lib/planner";
import { PRIMARY_CHANNELS } from "@/lib/channels";
import type { ChannelId } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const client = await requestClient(req);
    const body = await readJson<{
      assetId?: string;
      title?: string;
      objective?: "awareness" | "leads" | "sales" | "reviews";
      channels?: ChannelId[];
      dailyTarget?: number;
    }>(req);
    if (!body.assetId) return bad("상품을 선택하세요.");
    const asset = getAsset(body.assetId);
    if (!asset || asset.clientId !== client.id) return bad("상품을 찾을 수 없습니다.", 404);
    const channels = (body.channels?.length ? body.channels : PRIMARY_CHANNELS).filter((c) =>
      PRIMARY_CHANNELS.includes(c),
    );
    const keywords = clusterKeywords(asset, client.region);
    const campaign = createCampaign({
      clientId: client.id,
      assetId: asset.id,
      title: body.title?.trim() || `${asset.name} 런칭 캠페인`,
      objective: body.objective ?? "awareness",
      channels,
      keywords,
      dailyTarget: Math.max(1, Math.min(12, Number(body.dailyTarget) || 3)),
    });
    buildInitialPlan(campaign, asset);
    addActivity(client.id, "campaign", `캠페인 생성 — ${campaign.title}`, { campaignId: campaign.id });
    return ok({ campaign }, 201);
  } catch (e) {
    return errorResponse(e);
  }
}
