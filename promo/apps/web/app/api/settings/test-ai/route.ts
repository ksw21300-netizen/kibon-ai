import { NextRequest } from "next/server";
import { errorResponse, ok, readJson } from "@/lib/api";
import { testAiConnection } from "@/lib/ai";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ baseUrl?: string; apiKey?: string; model?: string; provider?: string }>(req);
    // 저장 전 테스트도 지원: 임시로 설정 덮어쓰기
    const { setSettings } = await import("@/lib/store");
    const patch: Record<string, string> = {};
    if (body.provider) patch.ai_provider = body.provider;
    if (body.baseUrl) patch.ai_base_url = body.baseUrl;
    if (body.model) patch.ai_model = body.model;
    if (body.apiKey) patch.ai_api_key = body.apiKey;
    if (Object.keys(patch).length) setSettings(patch);
    const result = await testAiConnection();
    return ok(result);
  } catch (e) {
    return errorResponse(e);
  }
}
