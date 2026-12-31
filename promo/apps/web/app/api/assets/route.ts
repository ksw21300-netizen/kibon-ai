import { NextRequest } from "next/server";
import { bad, errorResponse, ok, readJson, requestClient } from "@/lib/api";
import { addActivity, createAsset } from "@/lib/store";
import type { Asset } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const client = await requestClient(req);
    const body = await readJson<Partial<Asset>>(req);
    if (!body.name?.trim()) return bad("상품 이름을 입력하세요.");
    const asset = createAsset({
      clientId: client.id,
      type: body.type ?? "product",
      name: body.name.trim(),
      price: body.price ?? "",
      category: body.category ?? "",
      description: body.description ?? "",
      ingredients: body.ingredients ?? "",
      usps: body.usps ?? [],
      facts: body.facts ?? [],
      keywords: body.keywords ?? [],
      forbidden: body.forbidden ?? [],
      target: body.target ?? "",
      proof: body.proof ?? [],
      links: body.links ?? [],
      images: body.images ?? [],
    });
    addActivity(client.id, "asset", `상품 등록 — ${asset.name}`, { assetId: asset.id });
    return ok({ asset }, 201);
  } catch (e) {
    return errorResponse(e);
  }
}
