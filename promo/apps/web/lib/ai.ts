import { getAllSettings, getSetting } from "./store";
import { claudeCliComplete } from "./claude-cli";

export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  label: string;
  source: "settings" | "env";
}

export const AI_PRESETS: {
  provider: string;
  label: string;
  baseUrl: string;
  model: string;
  envKey: string;
  strength: string;
  recommendedFor: string;
}[] = [
  {
    provider: "anthropic",
    label: "Claude (Anthropic)",
    baseUrl: "https://api.anthropic.com/v1/messages",
    model: "claude-sonnet-4-5",
    envKey: "ANTHROPIC_API_KEY",
    strength: "한국어 뉘앙스·설득형 카피 최상",
    recommendedFor: "최종 카피, 롱폼 블로그, 캠페인 기획 (메인 추천)",
  },
  {
    provider: "claude-cli",
    label: "Claude 구독 (Claude Code CLI)",
    baseUrl: "",
    model: "sonnet",
    envKey: "CLAUDE_CLI_PATH",
    strength: "Claude Pro/Max 구독 그대로 사용 · API 키·종량제 결제 불필요",
    recommendedFor: "이미 Claude 구독 중이라면 추가 비용 0 (CLI 로그인만 필요)",
  },
  {
    provider: "gemini",
    label: "Gemini (Google)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
    model: "gemini-2.5-flash",
    envKey: "GEMINI_API_KEY",
    strength: "빠르고 저렴, 이미지 생성(Flash Image)까지",
    recommendedFor: "대량 초안, SNS 캡션, 카드 이미지 생성 (가성비 추천)",
  },
  {
    provider: "upstage",
    label: "Solar (Upstage)",
    baseUrl: "https://api.upstage.ai/v1/solar",
    model: "solar-pro2",
    envKey: "UPSTAGE_API_KEY",
    strength: "한국어 특화 · 저비용 · 국내 서버",
    recommendedFor: "한국어 블로그·카페 대량 생산 (비용 우선 추천)",
  },
  {
    provider: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    envKey: "OPENAI_API_KEY",
    strength: "안정적인 구조화 출력·JSON",
    recommendedFor: "기획·키워드·검수 등 구조화 작업",
  },
  {
    provider: "venice",
    label: "Venice AI",
    baseUrl: "https://api.venice.ai/api/v1",
    model: "qwen3-235b",
    envKey: "VENICE_API_KEY",
    strength: "저비용·검열 적음·다양한 오픈 모델",
    recommendedFor: "대량 변형 콘텐츠, 실험적 카피",
  },
  {
    provider: "ollama",
    label: "로컬 Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen4-hermes:latest",
    envKey: "OLLAMA_API_KEY",
    strength: "무료 · 데이터가 밖으로 나가지 않음",
    recommendedFor: "NOVIS CHAT과 같은 로컬 모델 재사용",
  },
];

export function getAiConfig(): AiConfig | null {
  const s = getAllSettings();
  const provider = s.ai_provider || "";
  const model = s.ai_model || "";
  const baseUrl = s.ai_base_url || "";
  const apiKey = s.ai_api_key || "";

  if (provider === "claude-cli" && model) {
    return {
      provider,
      baseUrl,
      apiKey: apiKey || "cli",
      model,
      label: `Claude 구독 · ${model} (CLI)`,
      source: "settings",
    };
  }

  if (provider && model && baseUrl && (apiKey || provider === "ollama" || provider === "custom")) {
    return {
      provider,
      baseUrl,
      apiKey: apiKey || "local",
      model,
      label: `${model}`,
      source: "settings",
    };
  }

  const envCandidates: [string, string][] = [
    ["ANTHROPIC_API_KEY", "anthropic"],
    ["OPENAI_API_KEY", "openai"],
    ["GEMINI_API_KEY", "gemini"],
    ["GOOGLE_API_KEY", "gemini"],
    ["UPSTAGE_API_KEY", "upstage"],
    ["VENICE_API_KEY", "venice"],
  ];
  for (const [envKey, prov] of envCandidates) {
    const key = process.env[envKey];
    if (!key) continue;
    const preset = AI_PRESETS.find((p) => p.provider === prov);
    if (!preset) continue;
    return {
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      apiKey: key,
      model: preset.model,
      label: `${preset.model} (${prov})`,
      source: "env",
    };
  }
  if (process.env.NOVIS_AI_API_KEY && process.env.NOVIS_AI_BASE_URL && process.env.NOVIS_AI_MODEL) {
    return {
      provider: "custom",
      baseUrl: process.env.NOVIS_AI_BASE_URL,
      apiKey: process.env.NOVIS_AI_API_KEY,
      model: process.env.NOVIS_AI_MODEL,
      label: process.env.NOVIS_AI_MODEL,
      source: "env",
    };
  }
  return null;
}

export function aiStatus(): { configured: boolean; label: string; provider: string; model: string } {
  const cfg = getAiConfig();
  if (!cfg) return { configured: false, label: "템플릿 엔진 (AI 키 미설정)", provider: "", model: "" };
  const preset = AI_PRESETS.find((p) => p.provider === cfg.provider);
  return {
    configured: true,
    label: `${preset?.label ?? cfg.provider} · ${cfg.model}`,
    provider: cfg.provider,
    model: cfg.model,
  };
}

export function parseJsonLoose<T>(text: string): T {
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error("AI 응답에서 JSON을 찾지 못했습니다.");
  }
}

export async function callAiText(
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<{ text: string; model: string }> {
  const cfg = getAiConfig();
  if (!cfg) throw new Error("AI 모델이 설정되지 않았습니다.");
  const maxTokens = opts.maxTokens ?? 3000;
  const temperature = opts.temperature ?? 0.7;

  if (cfg.provider === "claude-cli") {
    const { text, model } = await claudeCliComplete({
      model: cfg.model,
      system,
      prompt: user,
      timeoutMs: 150000,
    });
    return { text, model };
  }

  if (cfg.provider === "anthropic") {
    const res = await fetch(cfg.baseUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": cfg.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: maxTokens,
        temperature,
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    return { text, model: cfg.model };
  }

  const base = cfg.baseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw new Error(`${cfg.provider} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content ?? "";
  return { text, model: cfg.model };
}

export async function callAiJson<T>(
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<{ data: T; model: string }> {
  const { text, model } = await callAiText(system, user, opts);
  return { data: parseJsonLoose<T>(text), model };
}

export async function testAiConnection(): Promise<{
  ok: boolean;
  latencyMs: number;
  model: string;
  reply?: string;
  error?: string;
}> {
  const cfg = getAiConfig();
  if (!cfg) {
    const s = getAllSettings();
    const hasPartial = Boolean(s.ai_provider && s.ai_base_url && s.ai_model);
    return {
      ok: false,
      latencyMs: 0,
      model: s.ai_model || "",
      error: hasPartial
        ? "API 키가 저장되지 않았습니다. 키를 입력하거나 로컬 Ollama를 선택하세요."
        : "AI 설정이 비어 있습니다. 프리셋을 선택하고 API 키를 입력하세요.",
    };
  }
  const start = Date.now();
  try {
    const { text } = await callAiText(
      'You are a test responder. Reply with JSON only: {"ok": true, "message": "pong"}',
      "ping",
      { maxTokens: 60, temperature: 0 },
    );
    return { ok: true, latencyMs: Date.now() - start, model: cfg.model, reply: text.trim().slice(0, 120) };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: cfg.model,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function saveAiSettings(input: {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
}): void {
  const { setSettings } = require("./store") as typeof import("./store");
  const patch: Record<string, string> = {
    ai_provider: input.provider,
    ai_base_url: input.baseUrl,
    ai_model: input.model,
  };
  if (input.apiKey !== undefined) patch.ai_api_key = input.apiKey;
  setSettings(patch);
}

export function currentAiModelLabel(): string {
  const cfg = getAiConfig();
  if (!cfg) return "template";
  return `${cfg.provider}:${cfg.model}`;
}
