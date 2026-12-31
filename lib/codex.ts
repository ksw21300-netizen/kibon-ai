import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  DEFAULT_SYSTEM,
  codexModelDisplayName,
  codexModelSlug,
  type ModelInfo,
  type ToolTrace,
} from "./types";

const execFileAsync = promisify(execFile);
const IMAGE_MD_RE = /!\[([^\]]*)\]\((\/api\/uploads\/([^)]+))\)/g;
const MAX_IMAGES_PER_CALL = 12;
const MAX_IMAGE_BYTES = 8_000_000;
const CODEX_CHATGPT_BASE_URL = "https://chatgpt.com/backend-api/codex";
const CODEX_API_BASE_URL = "https://api.openai.com/v1";

export type CodexStatus = {
  installed: boolean;
  loggedIn: boolean;
  cliPath: string | null;
  authMethod?: "chatgpt" | "apikey" | "unknown";
};

export type CodexIncomingMessage = { role: "user" | "assistant"; content: string };

export type CodexInputItem =
  | { type: "text"; text: string }
  | { type: "localImage"; path: string };

export type CodexStreamResult = {
  content: string;
  reasoning: string;
  tools: ToolTrace[];
  promptTokens?: number;
  completionTokens?: number;
  error: string | null;
  aborted: boolean;
};

export type CodexStreamOptions = {
  model: string;
  systemPrompt: string;
  messages: CodexIncomingMessage[];
  uploadsDir: string;
  appUrl: string;
  toolsEnabled: boolean;
  imageBackend: "filter" | "local";
  imageEndpoint: string;
  imageModel: string;
  lastImage?: string;
  cwd?: string;
  sessionId?: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onReasoning: (delta: string) => void;
  onTool: (tool: ToolTrace) => void;
};

type FallbackCodexModel = { slug: string; displayName: string };

const FALLBACK_CODEX_MODELS: FallbackCodexModel[] = [
  { slug: "gpt-6-luna", displayName: "GPT-6-Luna" },
  { slug: "gpt-5.6-luna", displayName: "GPT-5.6-Luna" },
];

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Locate the local Codex CLI executable (works even when the app is launched from Finder). */
export function findCodexCli(): string | null {
  const envPath = process.env.CODEX_CLI_PATH?.trim();
  if (envPath) {
    if (path.isAbsolute(envPath) || envPath.includes(path.sep)) {
      if (isExecutableFile(envPath)) return envPath;
    } else {
      for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
        if (!dir) continue;
        const candidate = path.join(dir, envPath);
        if (isExecutableFile(candidate)) return candidate;
      }
    }
  }

  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "codex");
    if (isExecutableFile(candidate)) return candidate;
  }

  const home = os.homedir();
  const common = [
    path.join(home, ".local", "bin", "codex"),
    path.join(home, ".codex", "packages", "standalone", "current", "bin", "codex"),
    path.join(home, ".bun", "bin", "codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
  ];
  for (const candidate of common) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

/** Check whether Codex CLI is installed and signed in (ChatGPT account or API key). */
export async function getCodexStatus(): Promise<CodexStatus> {
  const cliPath = findCodexCli();
  if (!cliPath) return { installed: false, loggedIn: false, cliPath: null };

  let output = "";
  try {
    const result = await execFileAsync(cliPath, ["login", "status"], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  } catch (error) {
    const failed = error as { stdout?: string | Buffer; stderr?: string | Buffer };
    output = `${failed.stdout ?? ""}\n${failed.stderr ?? ""}`;
  }

  const loggedIn = /logged in/i.test(output) && !/not logged in/i.test(output);
  const authMethod = /chatgpt/i.test(output)
    ? "chatgpt"
    : /api[\s_-]?key|apikey/i.test(output)
      ? "apikey"
      : loggedIn
        ? "unknown"
        : undefined;
  return { installed: true, loggedIn, cliPath, authMethod };
}

function codexHomeDir(): string {
  return process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
}

function readCodexCatalog(): FallbackCodexModel[] {
  try {
    const raw = fs.readFileSync(path.join(codexHomeDir(), "models_cache.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      models?: {
        slug?: unknown;
        display_name?: unknown;
        visibility?: unknown;
        priority?: unknown;
        input_modalities?: unknown;
      }[];
    };
    const models = (Array.isArray(parsed.models) ? parsed.models : [])
      .filter((m) => {
        if (!m || typeof m.slug !== "string" || !m.slug.trim()) return false;
        if (m.slug === "codex-auto-review" || m.slug === "gpt-reserve") return false;
        return m.visibility === "list" || m.visibility === "default";
      })
      .sort((a, b) => Number(a.priority ?? 999) - Number(b.priority ?? 999))
      .map((m) => ({
        slug: String(m.slug).trim(),
        displayName: typeof m.display_name === "string" ? m.display_name : String(m.slug),
      }));
    if (models.length > 0) return models;
  } catch {
    // Cache may not exist yet; fall back to the current default Codex models.
  }
  return FALLBACK_CODEX_MODELS;
}

export async function listCodexModels(): Promise<ModelInfo[]> {
  const status = await getCodexStatus();
  if (!status.loggedIn) return [];
  return readCodexCatalog().map((m) => ({
    id: `codex-${m.slug}`,
    label: codexModelDisplayName(m.slug, m.displayName),
    provider: "codex" as const,
    capabilities: ["tools", "vision"],
  }));
}

export function friendlyCodexError(message: string): string {
  const text = message.trim();
  if (!text) return "ChatGPT Codex 모델에서 알 수 없는 오류가 발생했습니다.";
  if (/not logged in|login required|please log ?in|authenticate|authentication|unauthorized|\b401\b/i.test(text)) {
    return "ChatGPT Codex에 로그인되어 있지 않습니다. 터미널에서 `codex login`을 실행한 뒤 다시 시도하세요.";
  }
  if (/usage limit|rate limit|limit reached|hit your limit|too many requests|\b429\b/i.test(text)) {
    return "ChatGPT Codex 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요.";
  }
  if (/overloaded|\b529\b|service unavailable|\b503\b/i.test(text)) {
    return "ChatGPT Codex 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도하세요.";
  }
  if (/not supported.*chatgpt|chatgpt account/i.test(text)) {
    return "이 ChatGPT 계정에서 사용할 수 없는 Codex 모델입니다. 모델 목록을 새로고침해 보세요.";
  }
  if (/ENOENT|not found|no such file/i.test(text) && /codex/i.test(text)) {
    return "Codex CLI를 찾을 수 없습니다. Codex CLI를 설치하고 `codex login`으로 로그인하세요.";
  }
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/** Turn the chat history (including attached images) into Codex turn input items. */
export function buildCodexInputItems(
  messages: CodexIncomingMessage[],
  uploadsDir: string,
): CodexInputItem[] {
  const multi = messages.length > 1;
  const parts: string[] = [];
  const images: string[] = [];

  for (const m of messages) {
    const names: string[] = [];
    const text = m.content
      .replace(IMAGE_MD_RE, (_all: string, alt: string, _url: string, name: string) => {
        names.push(name);
        return `(이미지 첨부: ${alt || name})`;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const body = text || "(이미지 첨부)";
    parts.push(multi ? `${m.role === "user" ? "사용자" : "어시스턴트"}:\n${body}` : body);

    for (const name of names) {
      if (images.length >= MAX_IMAGES_PER_CALL) break;
      const safe = path.basename(name);
      const full = path.join(uploadsDir, safe);
      try {
        const stat = fs.statSync(full);
        if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) continue;
        images.push(full);
      } catch {
        // Missing upload file: keep the text marker only.
      }
    }
  }

  const transcript = multi
    ? `다음은 지금까지의 대화입니다. 마지막 사용자 메시지에 이어서 자연스럽게 답하세요.\n\n${parts.join("\n\n")}`
    : (parts[0] ?? "");
  return [
    { type: "text", text: transcript },
    ...images.map((full) => ({ type: "localImage" as const, path: full })),
  ];
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function formatTomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key);
}

/** Names of MCP servers configured in the user's config.toml (so we can disable them for clean, fast chats). */
function configuredMcpServerNames(): string[] {
  try {
    const text = fs.readFileSync(path.join(codexHomeDir(), "config.toml"), "utf8");
    const names = new Set<string>();
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(
        /^\s*\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\.[^\]]*)?\]\s*(?:#.*)?$/,
      );
      const name = m?.[1] ?? m?.[2] ?? m?.[3];
      if (name) names.add(name);
    }
    return [...names];
  } catch {
    return [];
  }
}

function buildServerArgs(opts: CodexStreamOptions, status: CodexStatus): string[] {
  const args = ["app-server", "--stdio", "--disable", "apps"];
  const baseUrl = status.authMethod === "apikey" ? CODEX_API_BASE_URL : CODEX_CHATGPT_BASE_URL;
  args.push("-c", `openai_base_url=${tomlString(baseUrl)}`);
  args.push("-c", 'approval_policy="never"');
  args.push("-c", 'model_reasoning_effort="medium"');
  args.push("-c", 'model_reasoning_summary="detailed"');

  for (const name of configuredMcpServerNames()) {
    args.push("-c", `mcp_servers.${formatTomlKey(name)}.enabled=false`);
  }

  if (opts.toolsEnabled) {
    const mcpScript = path.join(process.cwd(), "scripts", "kibon-mcp.mjs");
    const env = [
      `KIBON_APP_URL=${tomlString(opts.appUrl)}`,
      `KIBON_IMAGE_BACKEND=${tomlString(opts.imageBackend)}`,
      `KIBON_IMAGE_ENDPOINT=${tomlString(opts.imageEndpoint)}`,
      `KIBON_IMAGE_MODEL=${tomlString(opts.imageModel)}`,
      `KIBON_LAST_IMAGE=${tomlString(opts.lastImage ?? "")}`,
      `KIBON_WORKING_DIR=${tomlString(opts.cwd ?? "")}`,
      `KIBON_SESSION_ID=${tomlString(opts.sessionId ?? "")}`,
    ].join(",");
    args.push(
      "-c",
      "mcp_servers.kibon.enabled=true",
      "-c",
      `mcp_servers.kibon.command=${tomlString(process.execPath)}`,
      "-c",
      `mcp_servers.kibon.args=[${tomlString(mcpScript)}]`,
      "-c",
      `mcp_servers.kibon.env={${env}}`,
      "-c",
      'mcp_servers.kibon.default_tools_approval_mode="approve"',
      "-c",
      "mcp_servers.kibon.startup_timeout_sec=20",
    );
  }
  return args;
}

function mcpResultText(item: Record<string, unknown>): string {
  const error = item.error as { message?: unknown } | null | undefined;
  if (error && typeof error.message === "string" && error.message.trim()) return `오류: ${error.message}`;
  const result = item.result as { content?: unknown; structuredContent?: unknown } | null | undefined;
  if (result) {
    if (Array.isArray(result.content)) {
      const text = result.content
        .map((part) => {
          if (typeof part === "string") return part;
          if (part && typeof part === "object" && "text" in part) {
            return String((part as { text?: unknown }).text ?? "");
          }
          return JSON.stringify(part);
        })
        .filter(Boolean)
        .join("\n");
      if (text.trim()) return text;
    }
    if (result.structuredContent != null) return JSON.stringify(result.structuredContent);
  }
  const status = typeof item.status === "string" ? item.status : "";
  return status === "failed" ? "도구 실행 실패" : "";
}

/** Stream one response using the locally signed-in ChatGPT Codex CLI (app-server JSON-RPC). */
export async function runCodexStreaming(opts: CodexStreamOptions): Promise<CodexStreamResult> {
  const empty = (error: string | null, aborted = false): CodexStreamResult => ({
    content: "",
    reasoning: "",
    tools: [],
    error,
    aborted,
  });

  const cliPath = findCodexCli();
  if (!cliPath) {
    return empty("Codex CLI를 찾을 수 없습니다. Codex CLI를 설치하고 `codex login`으로 로그인하세요.");
  }
  const slug = codexModelSlug(opts.model).trim();
  if (!slug) return empty(`알 수 없는 Codex 모델입니다: ${opts.model}`);

  const status = await getCodexStatus();
  if (!status.installed) {
    return empty("Codex CLI를 찾을 수 없습니다. Codex CLI를 설치하고 `codex login`으로 로그인하세요.");
  }
  if (!status.loggedIn) {
    return empty("ChatGPT Codex에 로그인되어 있지 않습니다. 터미널에서 `codex login`을 실행한 뒤 다시 시도하세요.");
  }

  const input = buildCodexInputItems(opts.messages, opts.uploadsDir);
  const args = buildServerArgs(opts, status);
  const developerInstructions = opts.toolsEnabled
    ? "사용 가능한 kibon 도구(calculate, get_current_time, read_file, list_directory, write_file, run_command, edit_image)는 필요할 때 적극적으로 사용하세요. 도구 호출 결과는 최종 답변에 반영하세요."
    : "도구를 호출하지 말고 대화 내용만으로 답변하세요.";

  return new Promise<CodexStreamResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cliPath, args, {
        cwd: process.cwd(),
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      resolve(empty(friendlyCodexError(error instanceof Error ? error.message : String(error))));
      return;
    }

    let settled = false;
    let content = "";
    let reasoning = "";
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let lastError: string | null = null;
    let stderr = "";
    let aborted = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let seq = 0;
    let buffer = "";
    const pendingRpc = new Map<
      number,
      { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
    >();
    const streamedAgentIds = new Set<string>();
    const tools: ToolTrace[] = [];

    const write = (payload: Record<string, unknown>) => {
      if (settled || child.stdin?.destroyed) return;
      try {
        child.stdin?.write(`${JSON.stringify(payload)}\n`);
      } catch {
        // handled by process close/error
      }
    };

    const rpc = (method: string, params: Record<string, unknown>, timeoutMs = 20000) =>
      new Promise<unknown>((resolveRpc, rejectRpc) => {
        const id = ++seq;
        const timer = setTimeout(() => {
          pendingRpc.delete(id);
          rejectRpc(new Error(`${method} 응답 시간이 초과되었습니다.`));
        }, timeoutMs);
        timer.unref?.();
        pendingRpc.set(id, { resolve: resolveRpc, reject: rejectRpc, timer });
        write({ jsonrpc: "2.0", id, method, params });
      });

    const stopChild = () => {
      try {
        child.stdin?.end();
      } catch {
        // ignore
      }
      try {
        child.kill("SIGTERM");
      } catch {
        // already exited
      }
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already exited
        }
      }, 1500);
      killTimer.unref?.();
    };

    const cleanup = () => {
      opts.signal.removeEventListener("abort", onAbort);
      for (const pending of pendingRpc.values()) clearTimeout(pending.timer);
      pendingRpc.clear();
      if (killTimer) clearTimeout(killTimer);
    };

    const settle = (result: CodexStreamResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      for (const pending of [...pendingRpc.values()]) {
        try {
          pending.reject(new Error("Codex process closed"));
        } catch {
          // ignore
        }
      }
      pendingRpc.clear();
      stopChild();
      resolve(result);
    };

    const finishWithError = (message: string, isAborted = false) => {
      const fallback = content;
      settle({
        content: fallback,
        reasoning,
        tools,
        promptTokens,
        completionTokens,
        error: isAborted ? null : friendlyCodexError(message),
        aborted: isAborted,
      });
    };

    function onAbort() {
      aborted = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // already exited
      }
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already exited
        }
      }, 1500);
      killTimer.unref?.();
    }

    const handleItemCompleted = (item: Record<string, unknown>) => {
      const type = typeof item.type === "string" ? item.type : "";
      if (type === "agentMessage") {
        const id = String(item.id ?? "");
        const text = typeof item.text === "string" ? item.text : "";
        if (text && !streamedAgentIds.has(id)) {
          content += text;
          opts.onDelta(text);
        }
        return;
      }
      if (type === "reasoning" && !reasoning.trim()) {
        const summary = Array.isArray(item.summary)
          ? item.summary
              .map((part) =>
                typeof part === "string" ? part : String((part as { text?: unknown })?.text ?? ""),
              )
              .filter(Boolean)
              .join("\n")
          : "";
        const raw = Array.isArray(item.content)
          ? item.content
              .map((part) =>
                typeof part === "string" ? part : String((part as { text?: unknown })?.text ?? ""),
              )
              .filter(Boolean)
              .join("\n")
          : "";
        const text = [summary, raw].filter(Boolean).join("\n");
        if (text.trim()) {
          reasoning = text;
          opts.onReasoning(text);
        }
        return;
      }
      if (type === "mcpToolCall") {
        const server = typeof item.server === "string" ? item.server : "";
        const tool = typeof item.tool === "string" ? item.tool : "";
        if (!tool) return;
        const trace: ToolTrace = {
          name: server === "kibon" || !server ? tool : `${server}.${tool}`,
          args: JSON.stringify(item.arguments ?? {}),
          result: mcpResultText(item).slice(0, 4000),
        };
        tools.push(trace);
        opts.onTool(trace);
        return;
      }
      if (type === "commandExecution") {
        const command = typeof item.command === "string" ? item.command : "";
        if (!command) return;
        const output = typeof item.aggregatedOutput === "string" ? item.aggregatedOutput : "";
        const exitCode = typeof item.exitCode === "number" ? item.exitCode : null;
        const result = output || (exitCode !== null ? `종료 코드 ${exitCode}` : "");
        const trace: ToolTrace = {
          name: "shell",
          args: JSON.stringify({ command }),
          result: result.slice(0, 4000),
        };
        tools.push(trace);
        opts.onTool(trace);
      }
    };

    const handleMessage = (message: Record<string, unknown>) => {
      const method = typeof message.method === "string" ? message.method : "";
      if (message.id !== undefined) {
        if (!method) {
          const id = Number(message.id);
          const pending = pendingRpc.get(id);
          if (!pending) return;
          pendingRpc.delete(id);
          clearTimeout(pending.timer);
          const error = message.error as { message?: unknown } | undefined;
          if (error) pending.reject(new Error(String(error.message ?? "Codex RPC 오류")));
          else pending.resolve(message.result);
          return;
        }
        // Server request: answer approval requests automatically (approval policy is already "never").
        if (method.includes("requestApproval")) {
          write({ jsonrpc: "2.0", id: message.id, result: { decision: "accept" } });
        } else {
          write({ jsonrpc: "2.0", id: message.id, result: {} });
        }
        return;
      }

      const params = (message.params && typeof message.params === "object" ? message.params : {}) as Record<
        string,
        unknown
      >;
      if (method === "item/agentMessage/delta") {
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        const itemId = String(params.itemId ?? "");
        if (itemId) streamedAgentIds.add(itemId);
        content += delta;
        opts.onDelta(delta);
        return;
      }
      if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
        const delta = typeof params.delta === "string" ? params.delta : "";
        if (!delta) return;
        reasoning += delta;
        opts.onReasoning(delta);
        return;
      }
      if (method === "item/completed") {
        const item = params.item;
        if (item && typeof item === "object") handleItemCompleted(item as Record<string, unknown>);
        return;
      }
      if (method === "thread/tokenUsage/updated") {
        const tokenUsage = params.tokenUsage as
          | {
              total?: { inputTokens?: unknown; outputTokens?: unknown };
              last?: { inputTokens?: unknown; outputTokens?: unknown };
            }
          | undefined;
        const bucket = tokenUsage?.total ?? tokenUsage?.last;
        if (bucket) {
          const inputTokens = Number(bucket.inputTokens ?? 0);
          const outputTokens = Number(bucket.outputTokens ?? 0);
          if (inputTokens > 0) promptTokens = inputTokens;
          if (outputTokens > 0) completionTokens = outputTokens;
        }
        return;
      }
      if (method === "error") {
        const errorObj = params.error as { message?: unknown } | undefined;
        const messageText = typeof errorObj?.message === "string" ? errorObj.message : params.message;
        if (typeof messageText === "string" && messageText.trim()) lastError = messageText;
        return;
      }
      if (method === "turn/completed") {
        const turn = (params.turn && typeof params.turn === "object" ? params.turn : {}) as {
          status?: unknown;
          error?: { message?: unknown } | null;
          items?: unknown[];
        };
        const status = typeof turn.status === "string" ? turn.status : "completed";
        let error: string | null = null;
        if (status === "failed") {
          error =
            (typeof turn.error?.message === "string" ? turn.error.message : "") ||
            lastError ||
            "Codex 요청에 실패했습니다.";
        } else if (status === "interrupted" && !aborted) {
          error = "Codex 응답이 중단되었습니다.";
        }
        if (!content.trim() && Array.isArray(turn.items)) {
          for (let i = turn.items.length - 1; i >= 0; i--) {
            const item = turn.items[i] as { type?: unknown; text?: unknown; id?: unknown };
            if (item?.type === "agentMessage" && typeof item.text === "string" && item.text.trim()) {
              content = item.text;
              if (item.id) streamedAgentIds.add(String(item.id));
              opts.onDelta(item.text);
              break;
            }
          }
        }
        settle({
          content,
          reasoning,
          tools,
          promptTokens,
          completionTokens,
          error: error ? friendlyCodexError(error) : null,
          aborted,
        });
      }
    };

    const consumeLine = (line: string) => {
      if (!line.trim()) return;
      try {
        handleMessage(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON diagnostic lines.
      }
    };

    child.stdin?.on("error", () => {});
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        consumeLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (error) => {
      if (settled) return;
      finishWithError(error.message);
    });
    child.on("close", (code) => {
      if (settled) return;
      if (buffer.trim()) consumeLine(buffer);
      buffer = "";
      if (aborted) {
        finishWithError("", true);
        return;
      }
      const raw =
        lastError ||
        stderr.trim() ||
        (code !== null && code !== 0
          ? `Codex CLI가 종료되었습니다 (코드 ${code}).`
          : "ChatGPT Codex 모델에서 응답을 받지 못했습니다.");
      finishWithError(raw);
    });

    if (opts.signal.aborted) onAbort();
    else opts.signal.addEventListener("abort", onAbort, { once: true });

    void (async () => {
      try {
        await rpc("initialize", { clientInfo: { name: "kibon-chat", version: "1.0.0" } }, 12000);
        if (settled) return;
        write({ jsonrpc: "2.0", method: "initialized" });
        const thread = (await rpc(
          "thread/start",
          {
            model: slug,
            modelProvider: "openai",
            cwd: opts.cwd || process.cwd(),
            approvalPolicy: "never",
            sandbox: "read-only",
            ephemeral: true,
            baseInstructions: opts.systemPrompt || DEFAULT_SYSTEM,
            developerInstructions,
            serviceName: "kibon-chat",
          },
          20000,
        )) as { thread?: { id?: string } };
        if (settled) return;
        const threadId = thread?.thread?.id;
        if (!threadId) throw new Error("Codex 스레드를 시작하지 못했습니다.");
        await rpc(
          "turn/start",
          {
            threadId,
            effort: "medium",
            input,
          },
          20000,
        );
      } catch (error) {
        if (settled) return;
        if (aborted) finishWithError("", true);
        else finishWithError(error instanceof Error ? error.message : String(error));
      }
    })();
  });
}

/** Single-turn non-streaming completion (used for session titles). */
export async function codexComplete(options: {
  model: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}): Promise<string> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 45000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const result = await runCodexStreaming({
      model: options.model,
      systemPrompt: options.system,
      messages: [{ role: "user", content: options.prompt }],
      uploadsDir: path.join(process.cwd(), "data", "uploads"),
      appUrl: "",
      toolsEnabled: false,
      imageBackend: "filter",
      imageEndpoint: "",
      imageModel: "",
      signal: controller.signal,
      onDelta: () => {},
      onReasoning: () => {},
      onTool: () => {},
    });
    if (result.error) throw new Error(result.error);
    const text = result.content.trim();
    if (!text) throw new Error(result.aborted ? "Codex 응답 시간이 초과되었습니다." : "빈 응답을 받았습니다.");
    return text;
  } finally {
    clearTimeout(timer);
  }
}
