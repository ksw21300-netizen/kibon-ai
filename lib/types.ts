export type Role = "user" | "assistant" | "system";

export type SourceRef = {
  file: string;
  score: number;
  preview: string;
};

export type ToolTrace = {
  name: string;
  args: string;
  result: string;
};

export type Usage = {
  promptTokens?: number;
  completionTokens?: number;
  ms?: number;
  tokPerSec?: number;
};

export type MessageMeta = {
  sources?: SourceRef[];
  tools?: ToolTrace[];
  usage?: Usage;
  trimmed?: number;
  /** Saved chain-of-thought / reasoning text from thinking models (optional). */
  reasoning?: string;
};

export type ChatMessage = {
  id: number;
  role: Role;
  content: string;
  model: string | null;
  meta: MessageMeta | null;
  createdAt: string;
};

export type SessionInfo = {
  id: string;
  title: string;
  model: string;
  system: string;
  temperature: number | null;
  /** Optional working folder chosen for this chat (absolute path) or null for the app folder. */
  workingDir: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Settings = {
  baseUrl: string;
  apiKey: string;
  model: string;
  system: string;
  temperature: number;
  /** How many tokens of conversation history to send at most (older messages are dropped). */
  contextTokens: number;
  /** Max tokens for one answer. 0 = no limit. */
  maxTokens: number;
  responseStyle: "default" | "concise" | "detailed" | "code";
  theme: "system" | "light" | "dark";
  /** Sent to Ollama as keep_alive (e.g. "5m", "30m", "-1"). */
  keepAlive: string;
  toolsEnabled: boolean;
  ragEnabled: boolean;
  embeddingModel: string;
  /** Second model for side-by-side comparison. "" = off. */
  compareModel: string;
  /** Image editing engine: Pillow filter (default) or a local image-edit model endpoint. */
  imageBackend: "filter" | "local";
  /** Base URL of an OpenAI-compatible /images/edits server (used when imageBackend = "local"). */
  imageEndpoint: string;
  /** Model name sent to the local image-edit server (optional). */
  imageModel: string;
};

export type ModelProvider = "ollama" | "openai" | "claude" | "codex" | "hermes";

export function providerOfModel(id?: string | null): ModelProvider {
  if (isHermesModel(id)) return "hermes";
  if (isClaudeSubscriptionModel(id)) return "claude";
  if (isCodexSubscriptionModel(id)) return "codex";
  return "ollama";
}

export type ModelInfo = {
  id: string;
  /** Friendly display name when it differs from the technical id (e.g. Claude Sonnet). */
  label?: string;
  /** Which backend serves this model. Defaults to the connection's detected source. */
  provider?: ModelProvider;
  size?: number;
  context?: number;
  capabilities?: string[];
  running?: boolean;
  /** Embedding-only model (not usable for chat) */
  embedding?: boolean;
};

/**
 * Claude models available through the locally signed-in Claude Code CLI subscription
 * (Claude Pro/Max). The aliases always resolve to the latest model in each family.
 */
export const CLAUDE_MODELS: ModelInfo[] = [
  {
    id: "claude-sonnet",
    label: "Claude Sonnet",
    provider: "claude",
    capabilities: ["tools", "vision"],
  },
  {
    id: "claude-opus",
    label: "Claude Opus",
    provider: "claude",
    capabilities: ["tools", "vision"],
  },
  {
    id: "claude-haiku",
    label: "Claude Haiku",
    provider: "claude",
    capabilities: ["tools", "vision"],
  },
];

export const CLAUDE_MODEL_ALIASES: Record<string, string> = {
  "claude-sonnet": "sonnet",
  "claude-opus": "opus",
  "claude-haiku": "haiku",
};

export function isClaudeSubscriptionModel(id?: string | null): boolean {
  return Boolean(id && Object.prototype.hasOwnProperty.call(CLAUDE_MODEL_ALIASES, id));
}

/**
 * ChatGPT Codex models served through the locally signed-in Codex CLI (ChatGPT account).
 * App model ids are `codex-<codex model slug>` so the provider is known from the id alone.
 */
export const CODEX_MODEL_PREFIX = "codex-";

const CODEX_MODEL_LABELS: Record<string, string> = {
  "gpt-6-luna": "Codex GPT-6-Luna",
  "gpt-5.6-luna": "Codex GPT-5.6-Luna",
  "gpt-6.3-astra": "Codex GPT-6.3-Astra",
  "gpt-6.2-sol": "Codex GPT-6.2-Sol",
  "gpt-6.2-astra": "Codex GPT-6.2-Astra",
  "gpt-6-astra": "Codex GPT-6-Astra",
  "gpt-6.1-sol": "Codex GPT-6.1-Sol",
  "gpt-6.1-terra": "Codex GPT-6.1 Terra",
  "gpt-6-sol": "Codex GPT-6-Sol",
  "gpt-5.6-sol": "Codex GPT-5.6-Sol",
  "gpt-5.6-terra": "Codex GPT-5.6-Terra",
  "gpt-5.5": "Codex GPT-5.5",
};

export function isCodexSubscriptionModel(id?: string | null): boolean {
  return Boolean(id && id.startsWith(CODEX_MODEL_PREFIX) && id.length > CODEX_MODEL_PREFIX.length);
}

export function codexModelSlug(id: string): string {
  return id.startsWith(CODEX_MODEL_PREFIX) ? id.slice(CODEX_MODEL_PREFIX.length) : id;
}

export function codexModelDisplayName(slug: string, displayName?: string): string {
  const name = displayName?.trim() || CODEX_MODEL_LABELS[slug] || slug;
  return /^codex\b/i.test(name) ? name : `Codex ${name}`;
}

/** Auto routing pseudo-model: server picks local/preferred and falls back automatically. */
export const AUTO_MODEL_ID = "auto";

/** Local Hermes Agent profile exposed as a chat model (owns its own model/provider/tools/memory). */
export const HERMES_MODEL_ID = "hermes-agent";

export const HERMES_MODELS: ModelInfo[] = [
  {
    id: HERMES_MODEL_ID,
    label: "Hermes Agent",
    provider: "hermes",
    capabilities: ["tools", "vision"],
  },
];

export function isHermesModel(id?: string | null): boolean {
  return id === HERMES_MODEL_ID;
}

export function modelDisplayName(id?: string | null): string {
  if (!id) return "";
  if (id === AUTO_MODEL_ID) return "자동 선택 (Auto)";
  if (isHermesModel(id)) return "Hermes Agent";
  if (isCodexSubscriptionModel(id)) return codexModelDisplayName(codexModelSlug(id));
  return CLAUDE_MODELS.find((m) => m.id === id)?.label ?? id;
}

export const DEFAULT_BASE_URL = "http://localhost:11434/v1";
export const DEFAULT_CHAT_MODEL = "qwen4-hermes:latest";
/** Vision-capable local model used to describe images for text-only models (e.g. qwen4-hermes). */
export const DEFAULT_VISION_HELPER_MODEL = "qwen3-vl:8b";
export const DEFAULT_EMBEDDING_MODEL = "nomic-embed-text";
export const DEFAULT_SYSTEM =
  "당신은 사용자의 컴퓨터에서 실행되는 유능한 AI 어시스턴트입니다. 질문에 정확하고 간결하게 답하고, 필요한 경우 코드 예시를 들어 설명하세요. 한국어로 답하세요.";

export const RESPONSE_STYLES: { id: Settings["responseStyle"]; label: string; hint: string }[] = [
  { id: "default", label: "기본", hint: "" },
  { id: "concise", label: "간결하게", hint: "답변은 핵심만 2~4문장으로 짧게 하세요." },
  { id: "detailed", label: "자세하게", hint: "답변은 배경 설명과 예시를 포함해 자세히 설명하세요." },
  { id: "code", label: "코드 중심", hint: "답변은 실행 가능한 코드를 중심으로 쓰고, 설명은 코드 아래에 짧게 덧붙이세요." },
];

export const PRESETS: { name: string; baseUrl: string; apiKey: string; model: string; note: string }[] = [
  {
    name: "Ollama (로컬)",
    baseUrl: "http://localhost:11434/v1",
    apiKey: "ollama",
    model: "",
    note: "내 컴퓨터에서 무료로 실행. 모델은 목록에서 선택하세요.",
  },
  {
    name: "MLX (로컬·Mac)",
    baseUrl: "http://localhost:8080/v1",
    apiKey: "mlx",
    model: "",
    note: "mlx_lm.server 실행 시. Apple Silicon에서 가장 빠름.",
  },
  {
    name: "DeepSeek API",
    baseUrl: "https://api.deepseek.com/v1",
    apiKey: "",
    model: "deepseek-chat",
    note: "API 키 필요. 큰 모델을 클라우드에서 사용.",
  },
  {
    name: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: "",
    model: "qwen-plus",
    note: "API 키 필요. 알리바바 클라우드 Qwen.",
  },
];
