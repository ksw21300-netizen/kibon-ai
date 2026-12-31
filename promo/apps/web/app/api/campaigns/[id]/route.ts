import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson } from "@/lib/api";
import { addActivity, getCampaign, updateCampaign } from "@/lib/store";
import type { Campaign } from "@/lib/types";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const camp = getCampaign(id);
    if (!camp) return bad("캠페인을 찾을 수 없습니다.", 404);
    const body = await readJson<Partial<Campaign>>(req);
    const patch: Partial<Campaign> = {};
    if (body.status && ["active", "paused", "done"].includes(body.status)) patch.status = body.status;
    if (typeof body.title === "string" && body.title.trim()) patch.title = body.title.trim();
    if (body.dailyTarget != null) patch.dailyTarget = Math.max(1, Math.min(12, Number(body.dailyTarget) || 3));
    const campaign = updateCampaign(id, patch);
    if (patch.status) addActivity(camp.clientId, "campaign", `캠페인 ${patch.status === "active" ? "재개" : "일시정지"} — ${camp.title}`, { campaignId: id });
    return ok({ campaign });
  } catch (e) {
    return errorResponse(e);
  }
}
