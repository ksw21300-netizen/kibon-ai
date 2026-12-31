import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson } from "@/lib/api";
import { getAsset, updateAsset } from "@/lib/store";
import type { Asset } from "@/lib/types";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const existing = getAsset(id);
    if (!existing) return bad("상품을 찾을 수 없습니다.", 404);
    const body = await readJson<Partial<Asset>>(req);
    const patch: Partial<Asset> = {};
    const strFields: (keyof Asset)[] = ["type", "name", "price", "category", "description", "ingredients", "target"];
    for (const f of strFields) {
      if (typeof body[f] === "string") (patch as Record<string, unknown>)[f] = body[f];
    }
    const arrFields: (keyof Asset)[] = ["usps", "facts", "keywords", "forbidden", "proof", "links", "images"];
    for (const f of arrFields) {
      if (Array.isArray(body[f])) (patch as Record<string, unknown>)[f] = (body[f] as string[]).map((s) => String(s).trim()).filter(Boolean);
    }
    const asset = updateAsset(id, patch);
    return ok({ asset });
  } catch (e) {
    return errorResponse(e);
  }
}
