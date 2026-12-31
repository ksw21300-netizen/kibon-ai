import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  CLAUDE_MODEL_ALIASES,
  CLAUDE_MODELS,
  DEFAULT_SYSTEM,
  type ModelInfo,
  type ToolTrace,
} from "./types";

const execFileAsync = promisify(execFile);
const IMAGE_MD_RE = /!\[([^\]]*)\]\((\/api\/uploads\/([^)]+))\)/g;
const MAX_IMAGES_PER_CALL = 12;
const MAX_IMAGE_BYTES = 8_000_000;

export type ClaudeStatus = {
  installed: boolean;
  loggedIn: boolean;
  cliPath: string | null;
  plan?: string;
  authMethod?: string;
};

export type ClaudeIncomingMessage = { role: "user" | "assistant"; content: string };

type ClaudeContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

export type ClaudeStreamResult = {
  content: string;
  reasoning: string;
  tools: ToolTrace[];
  promptTokens?: number;
  completionTokens?: number;
  resolvedModel?: string;
  error: string | null;
  aborted: boolean;
};

export type ClaudeStreamOptions = {
  model: string;
  systemPrompt: string;
  messages: ClaudeIncomingMessage[];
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

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Locate the local Claude Code CLI executable (works even when launched from Finder). */
export function findClaudeCli(): string | null {
  const envPath = process.env.CLAUDE_CLI_PATH?.trim();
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
    const candidate = path.join(dir, "claude");
    if (isExecutableFile(candidate)) return candidate;
  }

  const home = os.homedir();
  const common = [
    path.join(home, ".local", "bin", "claude"),
    path.join(home, ".claude", "local", "claude"),
    path.join(home, ".bun", "bin", "claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ];
  for (const candidate of common) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

/** Check whether Claude Code is installed and signed in with a Claude subscription. */
export async function getClaudeStatus(): Promise<ClaudeStatus> {
  const cliPath = findClaudeCli();
  if (!cliPath) return { installed: false, loggedIn: false, cliPath: null };

  let stdout = "";
  try {
    const result = await execFileAsync(cliPath, ["auth", "status"], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    stdout = String(result.stdout ?? "");
  } catch (error) {
    const failed = error as { stdout?: string | Buffer };
    if (failed.stdout) stdout = String(failed.stdout);
  }

  try {
    const data = JSON.parse(stdout) as {
      loggedIn?: boolean;
      planTier?: string;
      subscriptionType?: string;
      authMethod?: string;
    };
    return {
      installed: true,
      loggedIn: Boolean(data.loggedIn),
      cliPath,
      plan: data.planTier ?? data.subscriptionType,
      authMethod: data.authMethod,
    };
  } catch {
    return { installed: true, loggedIn: false, cliPath };
  }
}

export async function listClaudeModels(): Promise<ModelInfo[]> {
  const status = await getClaudeStatus();
  if (!status.loggedIn) return [];
  return CLAUDE_MODELS.map((m) => ({ ...m, capabilities: [...(m.capabilities ?? [])] }));
}

export function friendlyClaudeError(message: string): string {
  const text = message.trim();
  if (!text) return "Claude 구독 모델에서 알 수 없는 오류가 발생했습니다.";
  if (/not logged in|please log ?in|login required|authenticate|authentication|oauth|credential|expired/i.test(text)) {
    return "Claude 구독에 로그인되어 있지 않습니다. 터미널에서 `claude auth login`을 실행한 뒤 다시 시도하세요.";
  }
  if (/usage limit|rate limit|limit reached|hit your limit|too many requests|\b429\b/i.test(text)) {
    return "Claude 구독 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요.";
  }
  if (/overloaded|\b529\b|service unavailable/i.test(text)) {
    return "Claude 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도하세요.";
  }
  if (/ENOENT|not found|no such file/i.test(text) && /claude/i.test(text)) {
    return "Claude Code CLI를 찾을 수 없습니다. Claude Code를 설치하고 `claude auth login`으로 로그인하세요.";
  }
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

function mimeForFile(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".bmp") return "image/bmp";
  return "image/jpeg";
}

/** Turn the chat history (including attached images) into Claude stream-json user content blocks. */
export function buildClaudeInputBlocks(
  messages: ClaudeIncomingMessage[],
  uploadsDir: string,
): ClaudeContentBlock[] {
  const blocks: ClaudeContentBlock[] = [];
  const multi = messages.length > 1;
  if (multi) {
    blocks.push({
      type: "text",
      text: "다음은 지금까지의 대화입니다. 마지막 사용자 메시지에 이어서 자연스럽게 답하세요.",
    });
  }

  let imageCount = 0;
  for (const m of messages) {
    const images: string[] = [];
    const text = m.content
      .replace(IMAGE_MD_RE, (_all: string, alt: string, _url: string, name: string) => {
        images.push(name);
        return `(이미지 첨부: ${alt || name})`;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const body = text || "(이미지 첨부)";
    blocks.push({
      type: "text",
      text: multi ? `${m.role === "user" ? "사용자" : "어시스턴트"}:\n${body}` : body,
    });

    for (const name of images) {
      if (imageCount >= MAX_IMAGES_PER_CALL) break;
      const safe = path.basename(name);
      const full = path.join(uploadsDir, safe);
      try {
        const stat = fs.statSync(full);
        if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) continue;
        blocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: mimeForFile(safe),
            data: fs.readFileSync(full).toString("base64"),
          },
        });
        imageCount++;
      } catch {
        // Missing upload file: keep the text marker only.
      }
    }
  }
  return blocks;
}

function buildMcpConfig(opts: ClaudeStreamOptions): string {
  return JSON.stringify({
    mcpServers: {
      kibon: {
        command: process.execPath,
        args: [path.join(process.cwd(), "scripts", "kibon-mcp.mjs")],
        env: {
          KIBON_APP_URL: opts.appUrl,
          KIBON_IMAGE_BACKEND: opts.imageBackend,
          KIBON_IMAGE_ENDPOINT: opts.imageEndpoint,
          KIBON_IMAGE_MODEL: opts.imageModel,
          KIBON_LAST_IMAGE: opts.lastImage ?? "",
          KIBON_WORKING_DIR: opts.cwd ?? "",
          KIBON_SESSION_ID: opts.sessionId ?? "",
        },
      },
    },
  });
}

const KIBON_MCP_TOOLS = [
  "mcp__kibon__get_current_time",
  "mcp__kibon__calculate",
  "mcp__kibon__read_file",
  "mcp__kibon__list_directory",
  "mcp__kibon__write_file",
  "mcp__kibon__run_command",
  "mcp__kibon__edit_image",
].join(",");

/** Stream one response using the user's local Claude Code subscription (headless print mode). */
export async function runClaudeStreaming(opts: ClaudeStreamOptions): Promise<ClaudeStreamResult> {
  const empty = (error: string | null, aborted = false): ClaudeStreamResult => ({
    content: "",
    reasoning: "",
    tools: [],
    error,
    aborted,
  });

  const cliPath = findClaudeCli();
  if (!cliPath) {
    return empty(
      "Claude Code CLI를 찾을 수 없습니다. 터미널에서 Claude Code를 설치한 뒤 `claude auth login`으로 로그인하세요.",
    );
  }
  const alias = CLAUDE_MODEL_ALIASES[opts.model];
  if (!alias) return empty(`알 수 없는 Claude 모델입니다: ${opts.model}`);

  const status = await getClaudeStatus();
  if (!status.installed) {
    return empty("Claude Code CLI를 찾을 수 없습니다. 설치 후 `claude auth login`으로 로그인하세요.");
  }
  if (!status.loggedIn) {
    return empty("Claude 구독에 로그인되어 있지 않습니다. 터미널에서 `claude auth login`을 실행한 뒤 다시 시도하세요.");
  }

  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--model",
    alias,
    "--tools",
    "",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--system-prompt",
    opts.systemPrompt || DEFAULT_SYSTEM,
  ];
  if (opts.toolsEnabled) {
    args.push(
      "--mcp-config",
      buildMcpConfig(opts),
      "--allowedTools",
      KIBON_MCP_TOOLS,
      "--permission-mode",
      "dontAsk",
    );
  }

  const blocks = buildClaudeInputBlocks(opts.messages, opts.uploadsDir);
  const inputLine = `${JSON.stringify({ type: "user", message: { role: "user", content: blocks } })}\n`;

  return new Promise<ClaudeStreamResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cliPath, args, {
        cwd: opts.cwd || process.cwd(),
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      resolve(empty(friendlyClaudeError(error instanceof Error ? error.message : String(error))));
      return;
    }

    let settled = false;
    let content = "";
    let reasoning = "";
    let resultText = "";
    let assistantText = "";
    let assistantThinking = "";
    let sawStreamText = false;
    let resultSeen = false;
    let resultError: string | null = null;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let resolvedModel: string | undefined;
    let stderr = "";
    let spawnError: string | null = null;
    let aborted = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const toolUses = new Map<string, { name: string; args: string }>();
    const tools: ToolTrace[] = [];

    const handleEvent = (evt: Record<string, unknown>) => {
      const type = evt.type;
      if (type === "stream_event") {
        const event = evt.event as {
          type?: string;
          delta?: { type?: string; text?: string; thinking?: string };
        };
        if (event?.type === "content_block_delta" && event.delta) {
          if (event.delta.type === "text_delta" && typeof event.delta.text === "string") {
            content += event.delta.text;
            sawStreamText = true;
            opts.onDelta(event.delta.text);
          } else if (event.delta.type === "thinking_delta" && typeof event.delta.thinking === "string") {
            reasoning += event.delta.thinking;
            opts.onReasoning(event.delta.thinking);
          }
        }
        return;
      }

      if (type === "assistant") {
        const message = evt.message as { content?: unknown[] } | undefined;
        for (const raw of Array.isArray(message?.content) ? message.content : []) {
          const block = raw as {
            type?: string;
            text?: string;
            thinking?: string;
            id?: string;
            name?: string;
            input?: unknown;
          };
          if (block.type === "tool_use" && block.id && block.name) {
            toolUses.set(block.id, {
              name: block.name.replace(/^mcp__kibon__/, ""),
              args: JSON.stringify(block.input ?? {}),
            });
          } else if (block.type === "text" && typeof block.text === "string") {
            if (!sawStreamText) assistantText += block.text;
          } else if (block.type === "thinking" && typeof block.thinking === "string") {
            if (!reasoning) assistantThinking += block.thinking;
          }
        }
        return;
      }

      if (type === "user") {
        const message = evt.message as { content?: unknown } | undefined;
        const items = Array.isArray(message?.content) ? message.content : [];
        for (const raw of items) {
          const block = raw as { type?: string; tool_use_id?: string; content?: unknown; is_error?: boolean };
          if (block.type !== "tool_result" || !block.tool_use_id) continue;
          const pending = toolUses.get(block.tool_use_id);
          if (!pending) continue;
          let text = "";
          if (typeof block.content === "string") {
            text = block.content;
          } else if (Array.isArray(block.content)) {
            text = block.content
              .map((part) => {
                if (typeof part === "string") return part;
                if (part && typeof part === "object" && "text" in part) {
                  return String((part as { text?: unknown }).text ?? "");
                }
                return JSON.stringify(part);
              })
              .join("\n");
          } else if (block.content != null) {
            text = JSON.stringify(block.content);
          }
          if (block.is_error) text = `오류: ${text}`;
          const trace: ToolTrace = { name: pending.name, args: pending.args, result: text.slice(0, 4000) };
          tools.push(trace);
          toolUses.delete(block.tool_use_id);
          opts.onTool(trace);
        }
        return;
      }

      if (type === "result") {
        resultSeen = true;
        if (typeof evt.result === "string") resultText = evt.result;
        const usage = evt.usage as
          | {
              input_tokens?: number;
              output_tokens?: number;
              cache_creation_input_tokens?: number;
              cache_read_input_tokens?: number;
            }
          | undefined;
        if (usage) {
          const input =
            Number(usage.input_tokens ?? 0) +
            Number(usage.cache_creation_input_tokens ?? 0) +
            Number(usage.cache_read_input_tokens ?? 0);
          const output = Number(usage.output_tokens ?? 0);
          if (input > 0) promptTokens = input;
          if (output > 0) completionTokens = output;
        }
        const modelUsage = evt.modelUsage as Record<string, unknown> | undefined;
        if (modelUsage) {
          const keys = Object.keys(modelUsage);
          if (keys[0]) resolvedModel = keys[0];
        }
        if (evt.is_error) {
          const subtype = typeof evt.subtype === "string" ? evt.subtype : "";
          resultError = resultText.trim() || `Claude 요청 실패${subtype ? ` (${subtype})` : ""}`;
        }
      }
    };

    let stdoutBuffer = "";
    const consumeLine = (line: string) => {
      if (!line.trim()) return;
      try {
        handleEvent(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON diagnostic lines.
      }
    };

    const cleanup = () => {
      opts.signal.removeEventListener("abort", onAbort);
      if (killTimer) clearTimeout(killTimer);
    };

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (stdoutBuffer.trim()) consumeLine(stdoutBuffer);
      stdoutBuffer = "";

      let error: string | null = null;
      if (!aborted) {
        if (resultError) {
          error = friendlyClaudeError(resultError);
        } else if (!resultSeen && !content.trim()) {
          const raw =
            spawnError ||
            stderr.trim() ||
            (code !== null && code !== 0
              ? `Claude CLI가 종료되었습니다 (코드 ${code}).`
              : "Claude 구독 모델에서 응답을 받지 못했습니다.");
          error = friendlyClaudeError(raw);
        }
      }

      if (!content.trim()) {
        const fallback = resultText.trim() || assistantText.trim();
        if (fallback) {
          content = fallback;
          opts.onDelta(fallback);
        }
      }
      if (!reasoning.trim() && assistantThinking.trim()) {
        reasoning = assistantThinking.trim();
        opts.onReasoning(reasoning);
      }

      resolve({
        content,
        reasoning,
        tools,
        promptTokens,
        completionTokens,
        resolvedModel,
        error,
        aborted,
      });
    };

    function onAbort() {
      aborted = true;
      try {
        child?.kill("SIGTERM");
      } catch {
        // already exited
      }
      killTimer = setTimeout(() => {
        try {
          child?.kill("SIGKILL");
        } catch {
          // already exited
        }
      }, 1500);
      killTimer.unref?.();
    }

    child.stdin?.on("error", () => {});
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdoutBuffer += chunk;
      let nl: number;
      while ((nl = stdoutBuffer.indexOf("\n")) !== -1) {
        consumeLine(stdoutBuffer.slice(0, nl));
        stdoutBuffer = stdoutBuffer.slice(nl + 1);
      }
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (error) => {
      spawnError = error.message;
      finish(null);
    });
    child.on("close", (code) => finish(code));

    if (opts.signal.aborted) onAbort();
    else opts.signal.addEventListener("abort", onAbort, { once: true });

    try {
      child.stdin?.write(inputLine);
      child.stdin?.end();
    } catch {
      // handled by process close / error
    }
  });
}

/** Single-turn non-streaming completion (used for session titles). */
export async function claudeComplete(options: {
  model: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}): Promise<string> {
  const cliPath = findClaudeCli();
  if (!cliPath) throw new Error("Claude Code CLI를 찾을 수 없습니다.");
  const alias = CLAUDE_MODEL_ALIASES[options.model] ?? options.model;
  const args = [
    "-p",
    options.prompt,
    "--output-format",
    "json",
    "--model",
    alias,
    "--tools",
    "",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--system-prompt",
    options.system,
  ];

  return new Promise<string>((resolve, reject) => {
    const child = spawn(cliPath, args, {
      cwd: process.cwd(),
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      reject(new Error("Claude 응답 시간이 초과되었습니다."));
    }, options.timeoutMs ?? 45000);
    timer.unref?.();

    const finish = (error: Error | null, text?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(text ?? "");
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish(new Error(friendlyClaudeError(error.message))));
    child.on("close", (code) => {
      try {
        const data = JSON.parse(stdout.trim()) as { result?: string; is_error?: boolean; subtype?: string };
        if (data.is_error) {
          finish(new Error(friendlyClaudeError(data.result || data.subtype || "Claude 요청에 실패했습니다.")));
          return;
        }
        const text = String(data.result ?? "").trim();
        if (!text) {
          finish(new Error(code && code !== 0 ? friendlyClaudeError(stderr.trim() || `Claude CLI 종료 코드 ${code}`) : "빈 응답을 받았습니다."));
          return;
        }
        finish(null, text);
      } catch {
        finish(
          new Error(
            friendlyClaudeError(
              stderr.trim() || (code && code !== 0 ? `Claude CLI 종료 코드 ${code}` : "Claude 응답을 해석하지 못했습니다."),
            ),
          ),
        );
      }
    });
  });
}
