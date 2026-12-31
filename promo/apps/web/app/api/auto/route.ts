import { NextRequest } from "next/server";
import { errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { runAutoTick, schedulerInfo } from "@/lib/scheduler";
import { listCampaigns, setSetting, updateCampaign } from "@/lib/store";

export const maxDuration = 180;

export async function POST(req: NextRequest) {
  try {
    const client = await requestClient(req);
    const body = await readJson<{
      action?: string;
      enabled?: boolean;
      auto_mode?: string;
      auto_use_ai?: boolean;
      dailyTarget?: number;
    }>(req);

    if (body.action === "toggle") {
      setSetting("auto_enabled", body.enabled ? "true" : "false");
      return ok({ info: schedulerInfo() });
    }
    if (body.action === "run") {
      const result = await runAutoTick({ force: true });
      return ok({ result, info: schedulerInfo() });
    }
    if (body.action === "settings") {
      if (body.auto_mode === "preview" || body.auto_mode === "real") setSetting("auto_mode", body.auto_mode);
      if (body.auto_use_ai != null) setSetting("auto_use_ai", body.auto_use_ai ? "true" : "false");
      if (body.dailyTarget != null) {
        const target = Math.max(1, Math.min(12, Number(body.dailyTarget) || 3));
        setSetting("auto_daily_target", String(target));
        for (const c of listCampaigns(client.id)) {
          if (c.status === "active") updateCampaign(c.id, { dailyTarget: target });
        }
      }
      return ok({ info: schedulerInfo() });
    }
    return ok({ info: schedulerInfo() });
  } catch (e) {
    return errorResponse(e);
  }
}
