import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ClaudeCliStatus {
  installed: boolean;
  loggedIn: boolean;
  cliPath: string | null;
  plan?: string;
  authMethod?: string;
  version?: string;
}

const CLAUDE_MODEL_ALIASES: Record<string, string> = {
  sonnet: "sonnet",
  "claude-sonnet": "sonnet",
  "claude-sonnet-4-5": "sonnet",
  "claude-sonnet-4.5": "sonnet",
  opus: "opus",
  "claude-opus": "opus",
  "claude-opus-4-5": "opus",
  haiku: "haiku",
  "claude-haiku": "haiku",
};

export function claudeCliModelAlias(model: string): string {
  const m = (model || "").trim();
  if (!m) return "sonnet";
  return CLAUDE_MODEL_ALIASES[m.toLowerCase()] ?? m;
}

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Locate the local Claude Code CLI executable (also when launched from Finder/Dock on macOS). */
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

/** Check whether Claude Code CLI is installed and signed in with a Claude subscription. */
export async function getClaudeCliStatus(): Promise<ClaudeCliStatus> {
  const cliPath = findClaudeCli();
  if (!cliPath) return { installed: false, loggedIn: false, cliPath: null };

  let version: string | undefined;
  try {
    const v = await execFileAsync(cliPath, ["--version"], { timeout: 4000, maxBuffer: 512 * 1024 });
    version = String(v.stdout ?? "").trim().split("\n")[0] || undefined;
  } catch {
    /* ignore */
  }

  let stdout = "";
  try {
    const result = await execFileAsync(cliPath, ["auth", "status"], {
      timeout: 6000,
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
      version,
    };
  } catch {
    return { installed: true, loggedIn: false, cliPath, version };
  }
}

export function friendlyClaudeCliError(message: string): string {
  const text = message.trim();
  if (!text) return "Claude 구독(CLI)에서 알 수 없는 오류가 발생했습니다.";
  if (/not logged in|please log ?in|login required|\/login|authenticate|authentication|oauth|credential|expired/i.test(text)) {
    return "Claude 구독 로그인이 필요합니다. 터미널에서 `claude auth login`을 실행해 로그인한 뒤 다시 시도하세요.";
  }
  if (/usage limit|rate limit|limit reached|hit your limit|too many requests|\b429\b/i.test(text)) {
    return "Claude 구독 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요 (또는 설정에서 모델을 haiku로 바꿔보세요).";
  }
  if (/overloaded|\b529\b|service unavailable/i.test(text)) {
    return "Claude 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도하세요.";
  }
  if (/ENOENT|not found|no such file/i.test(text)) {
    return "Claude Code CLI를 찾을 수 없습니다. Claude Code를 설치하고 `claude auth login`으로 로그인하세요.";
  }
  if (/EACCES|permission denied/i.test(text)) {
    return "Claude Code CLI 실행 권한이 없습니다. 설치 경로와 실행 권한을 확인하세요.";
  }
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

function parseCliJson(stdout: string): { result?: string; is_error?: boolean; subtype?: string } | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as { result?: string; is_error?: boolean; subtype?: string };
  } catch {
    /* fall through: CLI may print diagnostic lines before the JSON result */
  }
  const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.startsWith("{")) continue;
    try {
      return JSON.parse(line) as { result?: string; is_error?: boolean; subtype?: string };
    } catch {
      /* try previous line */
    }
  }
  return null;
}

/** Single-turn completion through the locally signed-in Claude Code CLI (Claude Pro/Max subscription). */
export async function claudeCliComplete(options: {
  model: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const cliPath = findClaudeCli();
  if (!cliPath) {
    throw new Error("Claude Code CLI를 찾을 수 없습니다. `claude auth login`으로 설치·로그인하세요.");
  }
  const alias = claudeCliModelAlias(options.model);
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

  return new Promise<{ text: string; model: string }>((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cliPath, args, {
        cwd: process.cwd(),
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(new Error(friendlyClaudeCliError(error instanceof Error ? error.message : String(error))));
      return;
    }

    let stdout = "";
    let stderr = "";
    let settled = false;
    const timeoutMs = options.timeoutMs ?? 150000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill("SIGTERM");
      } catch {
        /* ignore */
      }
      reject(new Error("Claude CLI 응답 시간이 초과되었습니다. 잠시 후 다시 시도하세요."));
    }, timeoutMs);
    timer.unref?.();

    const finish = (error: Error | null, text?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ text: text ?? "", model: alias });
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish(new Error(friendlyClaudeCliError(error.message))));
    child.on("close", (code) => {
      const data = parseCliJson(stdout);
      if (data) {
        if (data.is_error) {
          finish(new Error(friendlyClaudeCliError(data.result || data.subtype || "Claude 요청에 실패했습니다.")));
          return;
        }
        const text = String(data.result ?? "").trim();
        if (!text) {
          finish(
            new Error(
              code && code !== 0
                ? friendlyClaudeCliError(stderr.trim() || `Claude CLI 종료 코드 ${code}`)
                : "Claude CLI에서 빈 응답을 받았습니다.",
            ),
          );
          return;
        }
        finish(null, text);
        return;
      }
      finish(
        new Error(
          friendlyClaudeCliError(
            stderr.trim() || (code && code !== 0 ? `Claude CLI 종료 코드 ${code}` : "Claude 응답을 해석하지 못했습니다."),
          ),
        ),
      );
    });
  });
}
