import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_DIFF_CHARS = 80_000;
const SKIP_DIFF_NAMES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb"]);

export function expandHome(input: string): string {
  const text = String(input ?? "").trim();
  if (!text) return "";
  if (text === "~") return os.homedir();
  if (text.startsWith("~/")) return path.join(os.homedir(), text.slice(2));
  return text;
}

/** Validate and normalize a working folder path. Throws a user-facing error when invalid. */
export function resolveWorkingDir(input: string): string {
  const expanded = expandHome(input);
  if (!expanded) throw new Error("작업 폴더 경로가 비어 있습니다.");
  const resolved = path.resolve(expanded);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new Error(`작업 폴더를 찾을 수 없습니다: ${resolved}`);
  }
  if (!stat.isDirectory()) throw new Error(`폴더가 아닙니다: ${resolved}`);
  return resolved;
}

/** Like resolveWorkingDir but returns null when the input is empty or invalid (chat should not break). */
export function safeResolveWorkingDir(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  try {
    return resolveWorkingDir(input);
  } catch {
    return null;
  }
}

export function readAgentsMd(workingDir: string): string | null {
  try {
    const file = path.join(workingDir, "AGENTS.md");
    if (!fs.existsSync(file)) return null;
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 200_000) return null;
    const text = fs.readFileSync(file, "utf8").trim();
    if (!text) return null;
    return text.length > 12_000 ? `${text.slice(0, 12_000)}\n…(생략)` : text;
  } catch {
    return null;
  }
}

async function isGitRepo(dir: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

async function gitText(dir: string, args: string[], timeout = 8000): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, ...args], {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    const e = error as { stdout?: string; message?: string };
    if (typeof e.stdout === "string" && e.stdout) return e.stdout;
    return "";
  }
}

export type WorkspaceDiffFile = {
  path: string;
  status: string;
  code: string;
  untracked?: boolean;
};

export type WorkspaceDiff = {
  dir: string;
  isGit: boolean;
  branch: string | null;
  files: WorkspaceDiffFile[];
  diff: string;
  truncated: boolean;
  hasAgentsMd?: boolean;
  error?: string;
};

function statusLabel(code: string): string {
  const x = code[0] ?? " ";
  const y = code[1] ?? " ";
  if (code === "??") return "새 파일";
  if (x === "D" || y === "D") return "삭제";
  if (x === "R" || y === "R") return "이름 변경";
  if (x === "A" || y === "A") return "추가";
  if (x === "M" || y === "M") return "수정";
  if (x === "U" || y === "U") return "충돌";
  return "변경";
}

function parsePorcelain(porcelain: string): WorkspaceDiffFile[] {
  const files: WorkspaceDiffFile[] = [];
  for (const rawLine of porcelain.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (!line || line.startsWith("## ")) continue;
    // Porcelain v1: XY PATH (or "XY ORIG -> PATH")
    const code = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    const arrow = filePath.indexOf(" -> ");
    if (arrow !== -1) filePath = filePath.slice(arrow + 4).trim();
    filePath = filePath.replace(/^"(.*)"$/, "$1");
    files.push({ path: filePath, code, status: statusLabel(code), untracked: code === "??" });
  }
  return files;
}

function untrackedPreview(dir: string, files: WorkspaceDiffFile[]): string {
  const parts: string[] = [];
  let budget = 24_000;
  for (const file of files) {
    if (!file.untracked || budget <= 0) continue;
    if (SKIP_DIFF_NAMES.has(path.basename(file.path))) continue;
    const full = path.resolve(dir, file.path);
    if (!full.startsWith(path.resolve(dir) + path.sep)) continue;
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile() || stat.size > 120_000) continue;
      const buf = fs.readFileSync(full);
      if (buf.includes(0)) continue;
      const text = buf.toString("utf8").slice(0, budget);
      const lines = text.split("\n").slice(0, 200);
      const block = `diff --git a/${file.path} b/${file.path}\nnew file mode 100644\n--- /dev/null\n+++ b/${file.path}\n${lines
        .map((line) => `+${line}`)
        .join("\n")}\n`;
      parts.push(block);
      budget -= block.length;
    } catch {
      // skip unreadable
    }
  }
  return parts.join("");
}

export async function getWorkspaceDiff(dir: string, summaryOnly = false): Promise<WorkspaceDiff> {
  const resolved = resolveWorkingDir(dir);
  const hasAgentsMd = readAgentsMd(resolved) !== null;
  if (!(await isGitRepo(resolved))) {
    return { dir: resolved, isGit: false, branch: null, files: [], diff: "", truncated: false, hasAgentsMd };
  }

  const branchOut = (await gitText(resolved, ["symbolic-ref", "--short", "HEAD"])).trim();
  const branch = branchOut || (await gitText(resolved, ["rev-parse", "--short", "HEAD"])).trim() || null;
  const status = await gitText(resolved, ["status", "--porcelain=v1", "-b"]);
  const files = parsePorcelain(status);

  if (summaryOnly) {
    return { dir: resolved, isGit: true, branch, files, diff: "", truncated: false, hasAgentsMd };
  }

  let diff = await gitText(resolved, ["diff", "--no-color", "HEAD", "--"]);
  if (!diff) {
    diff = await gitText(resolved, ["diff", "--no-color", "--"]);
  }
  let truncated = false;
  if (diff.length > MAX_DIFF_CHARS) {
    diff = `${diff.slice(0, MAX_DIFF_CHARS)}\n…(diff 생략)`;
    truncated = true;
  }
  const extra = untrackedPreview(resolved, files);
  if (extra) {
    if (diff.length + extra.length > MAX_DIFF_CHARS) truncated = true;
    diff = `${diff}${diff && !diff.endsWith("\n") ? "\n" : ""}${extra}`.slice(0, MAX_DIFF_CHARS);
  }
  return { dir: resolved, isGit: true, branch, files, diff, truncated, hasAgentsMd };
}

export type WorkspaceBrowse = {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; isGit?: boolean }[];
  isGit: boolean;
  hasAgentsMd: boolean;
};

export function browseWorkspace(input?: string | null): WorkspaceBrowse {
  const start = input && input.trim() ? resolveWorkingDir(input) : os.homedir();
  const entries: { name: string; path: string; isGit?: boolean }[] = [];
  let dirs: fs.Dirent[] = [];
  try {
    dirs = fs.readdirSync(start, { withFileTypes: true });
  } catch {
    throw new Error(`폴더를 읽을 수 없습니다: ${start}`);
  }
  dirs
    .filter((d) => d.isDirectory() || d.isSymbolicLink())
    .sort((a, b) => a.name.localeCompare(b.name, "ko"))
    .slice(0, 200)
    .forEach((d) => {
      const full = path.join(start, d.name);
      try {
        if (!fs.statSync(full).isDirectory()) return;
      } catch {
        return;
      }
      entries.push({
        name: d.name,
        path: full,
        ...(fs.existsSync(path.join(full, ".git")) ? { isGit: true } : {}),
      });
    });
  const parent = path.dirname(start);
  return {
    path: start,
    parent: parent !== start ? parent : null,
    entries,
    isGit: fs.existsSync(path.join(start, ".git")),
    hasAgentsMd: readAgentsMd(start) !== null,
  };
}
