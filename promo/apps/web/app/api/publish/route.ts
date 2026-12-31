import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { publishContent, retryPublication } from "@/lib/publisher";
import { listContents } from "@/lib/store";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    await requestClient(req);
    const body = await readJson<{
      contentId?: string;
      mode?: "auto" | "preview" | "real";
      campaignId?: string;
      allApproved?: boolean;
      retryPublicationId?: string;
    }>(req);

    if (body.retryPublicationId) {
      const outcome = await retryPublication(body.retryPublicationId);
      return ok({ outcome });
    }

    const mode = body.mode === "real" ? "real" : body.mode === "preview" ? "preview" : "auto";

    if (body.campaignId && body.allApproved) {
      const approved = listContents({ campaignId: body.campaignId, status: "approved" });
      const outcomes = [];
      for (const c of approved) {
        outcomes.push(await publishContent(c.id, { mode }));
      }
      return ok({ outcomes, count: outcomes.length });
    }

    if (!body.contentId) return bad("contentId가 필요합니다.");
    const outcome = await publishContent(body.contentId, { mode });
    return ok({ outcome });
  } catch (e) {
    return errorResponse(e);
  }
}
