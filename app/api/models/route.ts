import OpenAI from "openai";
import { listClaudeModels } from "@/lib/claude";
import { listCodexModels } from "@/lib/codex";
import { listHermesModels } from "@/lib/hermes";
import { DEFAULT_BASE_URL, type ModelInfo } from "@/lib/types";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const baseUrl = (url.searchParams.get("baseUrl") || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const apiKey = url.searchParams.get("apiKey") || "ollama";
  const [claudeModels, codexModels, hermesModels] = await Promise.all([
    listClaudeModels(),
    listCodexModels(),
    listHermesModels(),
  ]);
  const subscriptionModels = [...claudeModels, ...codexModels, ...hermesModels];
  const subscriptionSource = claudeModels.length
    ? "claude"
    : codexModels.length
      ? "codex"
      : hermesModels.length
        ? "hermes"
        : "ollama";

  // 1) Ollama native API gives richer info (size, context length, capabilities, running models)
  const root = baseUrl.replace(/\/v1$/, "");
  try {
    const res = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(2500), cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        models?: {
          name: string;
          size?: number;
          capabilities?: string[];
          details?: { context_length?: number };
        }[];
      };

      let runningNames = new Set<string>();
      try {
        const ps = await fetch(`${root}/api/ps`, { signal: AbortSignal.timeout(2000), cache: "no-store" });
        if (ps.ok) {
          const psData = (await ps.json()) as { models?: { name?: string; model?: string }[] };
          runningNames = new Set((psData.models ?? []).map((m) => m.name ?? m.model ?? ""));
        }
      } catch {
        // /api/ps is optional
      }

      const models: ModelInfo[] = (data.models ?? []).map((m) => {
        const capabilities = m.capabilities ?? [];
        const embedding =
          capabilities.length > 0
            ? capabilities.includes("embedding") && !capabilities.includes("completion")
            : /embed|bge-m3|mxbai/i.test(m.name);
        return {
          id: m.name,
          provider: "ollama" as const,
          size: m.size,
          context: m.details?.context_length,
          capabilities,
          running: runningNames.has(m.name),
          embedding,
        };
      });
      const combined = [...models, ...subscriptionModels];
      return Response.json({
        models: combined,
        source: models.length ? "ollama" : subscriptionSource,
        root,
      });
    }
  } catch {
    // not an Ollama server; fall through to OpenAI-compatible listing
  }

  // 2) Any OpenAI-compatible server
  try {
    const client = new OpenAI({ baseURL: baseUrl, apiKey: apiKey || "ollama", timeout: 8000 });
    const list = await client.models.list();
    const models: ModelInfo[] = list.data
      .map((m) => ({
        id: m.id,
        provider: "openai" as const,
        embedding: /embed|bge-m3|mxbai/i.test(m.id),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const combined = [...models, ...subscriptionModels];
    return Response.json({
      models: combined,
      source: models.length ? "openai" : subscriptionSource === "ollama" ? "openai" : subscriptionSource,
      root,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (subscriptionModels.length) {
      return Response.json({ models: subscriptionModels, source: subscriptionSource, root });
    }
    return Response.json({ models: [], error: friendlyError(message), source: "unknown", root });
  }
}

function friendlyError(message: string): string {
  if (/connection|fetch failed|ECONNREFUSED/i.test(message)) {
    return "서버에 연결할 수 없습니다. 서버 주소와 실행 상태를 확인하세요.";
  }
  if (/401|invalid.*api key|unauthorized/i.test(message)) {
    return "API 키가 올바르지 않습니다.";
  }
  return message;
}
