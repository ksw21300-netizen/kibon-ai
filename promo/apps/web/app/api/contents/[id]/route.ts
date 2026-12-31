import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson } from "@/lib/api";
import { getAsset, getContent, updateContent } from "@/lib/store";
import { reviewContent } from "@/lib/review";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const content = getContent(id);
    if (!content) return bad("콘텐츠를 찾을 수 없습니다.", 404);
    const asset = getAsset(content.assetId);
    if (!asset) return bad("상품을 찾을 수 없습니다.", 404);
    const body = await readJson<{ title?: string; body?: string; hashtags?: string[]; meta?: Record<string, unknown> }>(req);
    const title = typeof body.title === "string" ? body.title.trim() : content.title;
    const text = typeof body.body === "string" ? body.body : content.body;
    const hashtags = Array.isArray(body.hashtags)
      ? body.hashtags.map((h) => String(h).replace(/^#/, "").trim()).filter(Boolean)
      : content.hashtags;
    const meta = body.meta && typeof body.meta === "object" ? { ...content.meta, ...body.meta } : content.meta;
    const review = reviewContent(
      { channel: content.channel, title, body: text, hashtags, images: content.images, meta },
      asset,
    );
    const updated = updateContent(id, {
      title,
      body: text,
      hashtags,
      meta,
      review: review.findings,
      score: review.score,
    });
    return ok({ content: updated });
  } catch (e) {
    return errorResponse(e);
  }
}
