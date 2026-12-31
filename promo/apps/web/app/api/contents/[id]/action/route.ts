import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import {
  addActivity,
  deleteContent,
  getAsset,
  getContent,
  updateContent,
} from "@/lib/store";
import { reviewContent, autoFixContent } from "@/lib/review";
import { regenerateContent } from "@/lib/pipeline";

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requestClient(req);
    const { id } = await params;
    const content = getContent(id);
    if (!content) return bad("콘텐츠를 찾을 수 없습니다.", 404);
    const asset = getAsset(content.assetId);
    if (!asset) return bad("상품을 찾을 수 없습니다.", 404);
    const body = await readJson<{ action?: string }>(req);

    switch (body.action) {
      case "review": {
        const review = reviewContent(
          { channel: content.channel, title: content.title, body: content.body, hashtags: content.hashtags, images: content.images, meta: content.meta },
          asset,
        );
        const updated = updateContent(id, { review: review.findings, score: review.score });
        return ok({ content: updated, review });
      }
      case "autofix": {
        const fixed = autoFixContent(
          { channel: content.channel, title: content.title, body: content.body, hashtags: content.hashtags, images: content.images, meta: content.meta },
          asset,
        );
        const review = reviewContent(fixed, asset);
        const updated = updateContent(id, {
          title: fixed.title,
          body: fixed.body,
          hashtags: fixed.hashtags,
          meta: fixed.meta,
          review: review.findings,
          score: review.score,
        });
        addActivity(content.clientId, "review", `자동 수정 적용 — ${fixed.title.slice(0, 36)}`, { contentId: id });
        return ok({ content: updated, review });
      }
      case "approve": {
        const updated = updateContent(id, { status: "approved" });
        addActivity(content.clientId, "approved", `승인 — ${content.title.slice(0, 40)}`, { contentId: id });
        return ok({ content: updated });
      }
      case "unapprove": {
        const updated = updateContent(id, { status: "needs_approval" });
        return ok({ content: updated });
      }
      case "regenerate": {
        const updated = await regenerateContent(id);
        return ok({ content: updated });
      }
      case "delete": {
        deleteContent(id);
        return ok({ ok: true });
      }
      default:
        return bad("알 수 없는 action입니다.");
    }
  } catch (e) {
    return errorResponse(e);
  }
}
