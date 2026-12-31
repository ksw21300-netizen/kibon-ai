import { NextRequest } from "next/server";
import { errorResponse, ok, readJson } from "@/lib/api";
import { aiStatus } from "@/lib/ai";
import { setSettings } from "@/lib/store";

const ALLOWED = new Set([
  "ai_provider",
  "ai_base_url",
  "ai_model",
  "ai_api_key",
  "public_base_url",
  "auto_mode",
  "auto_use_ai",
]);

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ settings?: Record<string, string> }>(req);
    const patch: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.settings ?? {})) {
      if (!ALLOWED.has(k)) continue;
      if (k === "ai_api_key" && v === "") continue;
      patch[k] = String(v);
    }
    if (Object.keys(patch).length) setSettings(patch);
    return ok({ ok: true, ai: aiStatus() });
  } catch (e) {
    return errorResponse(e);
  }
}
