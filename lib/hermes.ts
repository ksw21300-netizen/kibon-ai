import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HERMES_MODELS, type ModelInfo, type ToolTrace } from "./types";

const IMAGE_MD_RE = /!\[([^\]]*)\]\((\/api\/uploads\/([^)]+))\)/g;
const MAX_IMAGE_BYTES = 20_000_000;
const MAX_TOOL_RESULT_CHARS = 4000;

export type HermesStatus = {
  installed: boolean;
  loggedIn: boolean;
  cliPath: string | null;
  model: string | null;
  provider: string | null;
  profile: string | null;
  gatewayRunning: boolean;
};

export type HermesIncomingMessage = { role: "user" | "assistant"; content: string };

export type HermesPromptOptions = {
  messages: HermesIncomingMessage[];
  uploadsDir: string;
  /** When resuming a Hermes session, only the latest user message is sent. */
  resume?: boolean;
  /** Optional Kibon instructions (custom system prompt, style, selected skills, RAG context). */
  extraInstructions?: string;
};

export type HermesPrompt = {
  prompt: string;
  imagePath?: string;
};

export type HermesStreamOptions = {
  prompt: string;
  resumeId?: string | null;
  imagePath?: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onTool: (tool: ToolTrace) => void;
  /** Test / advanced overrides. */
  cliPath?: string | null;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
};

export type HermesStreamResult = {
  content: string;
  tools: ToolTrace[];
  promptTokens?: number;
  completionTokens?: number;
  sessionId?: string;
  error: string | null;
  aborted: boolean;
};

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Locate the local Hermes Agent CLI executable. */
export function findHermesCli(): string | null {
  const envPath = process.env.HERMES_CLI_PATH?.trim();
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
    const candidate = path.join(dir, "hermes");
    if (isExecutableFile(candidate)) return candidate;
  }

  const home = os.homedir();
  const common = [
    path.join(home, ".local", "bin", "hermes"),
    path.join(home, ".hermes", "bin", "hermes"),
    "/opt/homebrew/bin/hermes",
    "/usr/local/bin/hermes",
    "/Applications/Hermes Agent.app/Contents/Resources/agent-payload/bin/hermes",
    "/Applications/Hermes Agent 2.app/Contents/Resources/agent-payload/bin/hermes",
    path.join(home, "Applications/Hermes Agent.app/Contents/Resources/agent-payload/bin/hermes"),
  ];
  for (const candidate of common) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

function hermesHomeDir(): string {
  return path.resolve(process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes"));
}

function readActiveProfile(baseDir: string): string | null {
  const fromEnv = process.env.HERMES_PROFILE?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.join(baseDir, "active_profile"), "utf8").trim();
    const first = raw.split(/\r?\n/)[0]?.trim();
    return first || null;
  } catch {
    return null;
  }
}

function stripYamlScalar(raw: string): string {
  let value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  return value.replace(/\s+#.*$/, "").trim();
}

type HermesConfigInfo = {
  model: string | null;
  provider: string | null;
  baseUrl: string | null;
};

/** Read the small `model:` block from Hermes config.yaml without a YAML dependency. */
function readHermesModelConfig(configPath: string): HermesConfigInfo {
  const info: HermesConfigInfo = { model: null, provider: null, baseUrl: null };
  let raw = "";
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch {
    return info;
  }
  const lines = raw.split(/\r?\n/);
  let inModelBlock = false;
  for (const line of lines) {
    const top = line.match(/^model:\s*(.*)$/);
    if (top) {
      const inline = stripYamlScalar(top[1]);
      if (inline && !inline.startsWith("{")) info.model = inline;
      inModelBlock = true;
      continue;
    }
    if (!inModelBlock) continue;
    if (/^\S/.test(line)) {
      inModelBlock = false;
      continue;
    }
    if (!/^\s+/.test(line)) continue;
    const keyValue = line.match(/^\s+(default|provider|base_url):\s*(.*)$/);
    if (!keyValue) continue;
    const value = stripYamlScalar(keyValue[2]);
    if (!value) continue;
    if (keyValue[1] === "default") info.model = value;
    else if (keyValue[1] === "provider") info.provider = value;
    else if (keyValue[1] === "base_url") info.baseUrl = value;
  }
  return info;
}

function isPidRunning(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function gatewayRunning(lockPath: string): boolean {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw) as { pid?: unknown };
    return typeof parsed.pid === "number" && isPidRunning(parsed.pid);
  } catch {
    return false;
  }
}

/** Check whether the local Hermes Agent CLI and active profile are installed/configured. */
export async function getHermesStatus(): Promise<HermesStatus> {
  const cliPath = findHermesCli();
  const baseDir = hermesHomeDir();
  const profile = readActiveProfile(baseDir);
  const profileDir = profile ? path.join(baseDir, "profiles", profile) : baseDir;
  const profileConfig = path.join(profileDir, "config.yaml");
  const fallbackConfig = path.join(baseDir, "config.yaml");
  const configPath = fs.existsSync(profileConfig) ? profileConfig : fallbackConfig;
  const config = readHermesModelConfig(configPath);
  const installed = Boolean(cliPath);
  return {
    installed,
    loggedIn: installed && Boolean(config.model && config.provider),
    cliPath,
    model: config.model,
    provider: config.provider,
    profile,
    gatewayRunning: gatewayRunning(path.join(profileDir, "gateway.lock")),
  };
}

export async function listHermesModels(): Promise<ModelInfo[]> {
  const status = await getHermesStatus();
  if (!status.installed) return [];
  return HERMES_MODELS.map((m) => ({ ...m, capabilities: [...(m.capabilities ?? [])] }));
}

export function friendlyHermesError(message: string): string {
  const text = message.trim();
  if (!text) return "Hermes Agent에서 알 수 없는 오류가 발생했습니다.";
  if (/Hermes Agent CLI를 찾을 수 없습니다/i.test(text)) return text;
  if (/Hermes Agent 모델 인증/.test(text)) return text;
  if (/OpenRouter rejected|invalid api key|unauthorized|user not found|HTTP 401|not logged in|login required|please log ?in|oauth|credential|expired/i.test(text)) {
    if (/codex|chatgpt/i.test(text)) {
      return "Hermes Agent의 ChatGPT/Codex 로그인이 필요합니다. 터미널에서 `hermes status` 또는 `hermes model`로 인증 상태를 확인하세요.";
    }
    return "Hermes Agent 모델 인증에 실패했습니다. 터미널에서 `hermes status` 또는 `hermes model`로 프로바이더·로그인을 확인한 뒤 다시 시도하세요.";
  }
  if (/usage limit|rate limit|limit reached|hit your limit|too many requests|\b429\b/i.test(text)) {
    return "Hermes Agent 모델 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요.";
  }
  if (/session.*(?:not found|does not exist|unknown)|(?:unknown|no such).*session/i.test(text)) {
    return "Hermes 세션을 찾을 수 없습니다. 대화를 다시 생성하거나 새 대화로 시작해 보세요.";
  }
  if (/gateway.*(?:unavailable|not running|failed|connection)|(?:cannot|failed to) connect.*gateway/i.test(text)) {
    return "Hermes 게이트웨이에 연결할 수 없습니다. Hermes Agent가 실행 중인지 확인한 뒤 다시 시도하세요.";
  }
  if (/overloaded|\b529\b|service unavailable|\b503\b/i.test(text)) {
    return "Hermes Agent 모델 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도하세요.";
  }
  if (/timed? ?out|timeout/i.test(text)) {
    return "Hermes Agent 응답 시간이 초과되었습니다. 다시 시도하세요.";
  }
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

function readableImage(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size > 0 && stat.size <= MAX_IMAGE_BYTES;
  } catch {
    return false;
  }
}

/** Turn Kibon chat messages into a Hermes `-q` prompt plus an optional local image path. */
export function buildHermesPrompt(opts: HermesPromptOptions): HermesPrompt {
  const source = opts.resume ? opts.messages.slice(-1) : opts.messages;
  let imagePath: string | undefined;

  const renderContent = (content: string): string =>
    content
      .replace(IMAGE_MD_RE, (_all: string, alt: string, _url: string, name: string) => {
        const safe = path.basename(name);
        const full = path.join(opts.uploadsDir, safe);
        if (readableImage(full)) imagePath = full;
        const label = alt || safe;
        try {
          if (fs.statSync(full).isFile()) return `(이미지 첨부: ${label} — ${full})`;
        } catch {
          // fall through to marker only
        }
        return `(이미지 첨부: ${label})`;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const blocks = source.map((m) => {
    const body = renderContent(m.content) || "(이미지 첨부)";
    return source.length > 1 ? `${m.role === "user" ? "사용자" : "어시스턴트"}:\n${body}` : body;
  });
  let body = blocks.join("\n\n");
  if (source.length > 1) {
    body = `다음은 지금까지의 대화입니다. 마지막 사용자 메시지에 이어서 자연스럽게 답하세요.\n\n${body}`;
  }
  const extra = (opts.extraInstructions ?? "").trim();
  const prompt = extra ? `[NOVIS CHAT 추가 지침]\n${extra}\n\n${body}` : body;
  return { prompt, ...(imagePath ? { imagePath } : {}) };
}

function cleanStderr(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !/^Bitwarden Secrets Manager:/i.test(line) &&
        !/^Session:\s/i.test(line) &&
        !/^session_id:/i.test(line),
    )
    .join("\n");
}

function formatToolResult(raw: string, isError: boolean): string {
  let text = raw;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as { output?: unknown; exit_code?: unknown; error?: unknown };
      if ("output" in obj || "exit_code" in obj || "error" in obj) {
        const parts: string[] = [];
        if (typeof obj.output === "string" && obj.output.trim()) parts.push(obj.output.trim());
        else if (obj.output != null) parts.push(JSON.stringify(obj.output));
        if (obj.error != null && String(obj.error).trim()) parts.push(`오류: ${String(obj.error)}`);
        if (typeof obj.exit_code === "number" && obj.exit_code !== 0) parts.push(`(종료 코드 ${obj.exit_code})`);
        if (parts.length) text = parts.join("\n");
      }
    }
  } catch {
    // Plain text output: keep as is.
  }
  if (isError && !/^오류:/.test(text)) text = `오류: ${text}`;
  return text;
}

/** Run one Hermes Agent turn through the local CLI and translate its stream-json events. */
export function runHermesStreaming(opts: HermesStreamOptions): Promise<HermesStreamResult> {
  const empty = (error: string | null, aborted = false): HermesStreamResult => ({
    content: "",
    tools: [],
    error,
    aborted,
  });

  const cliPath = opts.cliPath !== undefined ? opts.cliPath : findHermesCli();
  if (!cliPath) {
    return Promise.resolve(
      empty(
        "Hermes Agent CLI를 찾을 수 없습니다. Hermes Agent를 설치하거나 `HERMES_CLI_PATH` 환경변수로 경로를 지정하세요.",
      ),
    );
  }

  const args = ["chat", "-q", opts.prompt, "--format", "stream-json", "--yolo"];
  if (opts.resumeId) args.push("--resume", opts.resumeId);
  if (opts.imagePath) args.push("--image", opts.imagePath);

  return new Promise<HermesStreamResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      const workdir = opts.cwd ?? process.env.HERMES_WORKDIR?.trim() ?? process.cwd();
      child = spawn(cliPath, args, {
        cwd: path.resolve(workdir),
        env: { ...process.env, ...(opts.env ?? {}) },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve(empty(error instanceof Error ? error.message : String(error)));
      return;
    }

    let settled = false;
    let aborted = false;
    let stdoutBuffer = "";
    let stderr = "";
    let spawnError: string | null = null;
    let resultSeen = false;
    let resultText = "";
    let resultError: string | null = null;
    let resultExitCode: number | null = null;
    let sessionId: string | undefined;
    let content = "";
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const tools: ToolTrace[] = [];
    const pendingById = new Map<string, { name: string; args: string }>();
    const pendingByName = new Map<string, { name: string; args: string }[]>();

    const handleEvent = (evt: Record<string, unknown>) => {
      const type = evt.type;
      if (type === "text") {
        if (typeof evt.text === "string" && evt.text) {
          content += evt.text;
          opts.onDelta(evt.text);
        }
        return;
      }
      if (type === "tool_use") {
        const name = typeof evt.name === "string" && evt.name ? evt.name : "tool";
        let argsText = "{}";
        if (evt.input !== undefined) {
          try {
            argsText = JSON.stringify(evt.input);
          } catch {
            argsText = String(evt.input);
          }
        }
        const entry = { name, args: argsText };
        const id = typeof evt.tool_call_id === "string" ? evt.tool_call_id : "";
        if (id) pendingById.set(id, entry);
        const queue = pendingByName.get(name) ?? [];
        queue.push(entry);
        pendingByName.set(name, queue);
        return;
      }
      if (type === "tool_result") {
        const name = typeof evt.name === "string" && evt.name ? evt.name : "tool";
        const id = typeof evt.tool_call_id === "string" ? evt.tool_call_id : "";
        let pending = id ? pendingById.get(id) : undefined;
        if (id) pendingById.delete(id);
        if (!pending) {
          const queue = pendingByName.get(name);
          if (queue?.length) pending = queue.shift();
        } else {
          const queue = pendingByName.get(pending.name);
          if (queue) {
            const idx = queue.indexOf(pending);
            if (idx >= 0) queue.splice(idx, 1);
          }
        }
        let output = "";
        if (typeof evt.output === "string") output = evt.output;
        else if (evt.output != null) {
          try {
            output = JSON.stringify(evt.output);
          } catch {
            output = String(evt.output);
          }
        }
        output = formatToolResult(output, Boolean(evt.is_error));
        const trace: ToolTrace = {
          name: pending?.name ?? name,
          args: pending?.args ?? "{}",
          result: output.slice(0, MAX_TOOL_RESULT_CHARS),
        };
        tools.push(trace);
        opts.onTool(trace);
        return;
      }
      if (type === "result") {
        resultSeen = true;
        if (typeof evt.session_id === "string" && evt.session_id) sessionId = evt.session_id;
        if (typeof evt.exit_code === "number") resultExitCode = evt.exit_code;
        if (typeof evt.text === "string") resultText = evt.text;
        if (typeof evt.error === "string" && evt.error.trim()) resultError = evt.error.trim();
        const tokens = evt.tokens as { input?: unknown; output?: unknown } | undefined;
        if (tokens) {
          const input = Number(tokens.input ?? 0);
          const output = Number(tokens.output ?? 0);
          if (Number.isFinite(input) && input > 0) promptTokens = input;
          if (Number.isFinite(output) && output > 0) completionTokens = output;
        }
      }
    };

    const consumeLine = (line: string) => {
      if (!line.trim()) return;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          handleEvent(parsed as Record<string, unknown>);
        }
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
          error = resultError;
        } else if (resultExitCode !== null && resultExitCode !== 0) {
          error = resultText.trim() || cleanStderr(stderr) || `Hermes Agent가 종료되었습니다 (코드 ${resultExitCode}).`;
        } else if (!resultSeen && !content.trim()) {
          error =
            spawnError ||
            cleanStderr(stderr) ||
            (code !== null && code !== 0
              ? `Hermes Agent가 종료되었습니다 (코드 ${code}).`
              : "Hermes Agent에서 응답을 받지 못했습니다.");
        }
      }

      if (!content.trim() && resultText.trim() && !error) {
        content = resultText;
        opts.onDelta(resultText);
      }

      resolve({
        content,
        tools,
        promptTokens,
        completionTokens,
        sessionId,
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
  });
}
