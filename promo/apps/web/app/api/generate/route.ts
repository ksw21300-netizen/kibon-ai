import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { generateContent } from "@/lib/pipeline";
import { getCampaign, listPlans } from "@/lib/store";
import type { ChannelId } from "@/lib/types";

export const maxDuration = 180;

export async function POST(req: NextRequest) {
  try {
    await requestClient(req);
    const body = await readJson<{
      campaignId?: string;
      planId?: string;
      assetId?: string;
      channel?: ChannelId;
      keyword?: string;
      angle?: string;
      variant?: "A" | "B";
      useAi?: boolean;
      generatePlanned?: boolean;
    }>(req);

    if (body.planId) {
      const content = await generateContent({
        planId: body.planId,
        autoApprove: false,
        useAi: body.useAi !== false,
      });
      return ok({ content }, 201);
    }

    if (body.campaignId) {
      const campaign = getCampaign(body.campaignId);
      if (!campaign) return bad("캠페인을 찾을 수 없습니다.", 404);
      if (body.channel) {
        const content = await generateContent({
          campaignId: campaign.id,
          channel: body.channel,
          keyword: body.keyword,
          angle: body.angle,
          variant: body.variant,
          autoApprove: false,
          useAi: body.useAi !== false,
        });
        return ok({ content }, 201);
      }
      const planned = listPlans(campaign.id).filter((p) => p.status === "planned").slice(0, 16);
      if (!planned.length) return bad("생성할 예정 플랜이 없습니다. 플랜을 추가하거나 빠른 생성을 이용하세요.");
      const contents = [];
      for (const plan of planned) {
        contents.push(
          await generateContent({ planId: plan.id, autoApprove: false, useAi: body.useAi !== false }),
        );
      }
      return ok({ contents, count: contents.length }, 201);
    }

    if (!body.assetId || !body.channel) return bad("assetId와 channel이 필요합니다.");
    const content = await generateContent({
      assetId: body.assetId,
      channel: body.channel,
      keyword: body.keyword,
      angle: body.angle,
      variant: body.variant,
      autoApprove: false,
      useAi: body.useAi !== false,
    });
    return ok({ content }, 201);
  } catch (e) {
    return errorResponse(e);
  }
}
