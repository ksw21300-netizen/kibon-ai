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

/* ---------------- File tree & preview ---------------- */

const TREE_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  ".venv",
  "venv",
  "__pycache__",
  ".cache",
  ".turbo",
  "coverage",
  "out",
  ".idea",
  ".vscode",
  "target",
  ".gradle",
  ".pytest_cache",
]);
const TREE_MAX_FILES = 800;
const PREVIEW_MAX_BYTES = 1_500_000;
const PREVIEW_MAX_CHARS = 300_000;

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
};

const TEXT_MIME: Record<string, string> = {
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mdx": "text/markdown; charset=utf-8",
  ".markdown": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonc": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".yml": "text/yaml; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".ts": "text/typescript; charset=utf-8",
  ".tsx": "text/typescript; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".ini": "text/plain; charset=utf-8",
  ".toml": "text/plain; charset=utf-8",
  ".sql": "text/plain; charset=utf-8",
};

const CODE_LANGUAGES: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "jsx",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".json": "json",
  ".jsonc": "json",
  ".css": "css",
  ".scss": "scss",
  ".less": "less",
  ".html": "html",
  ".htm": "html",
  ".xml": "xml",
  ".vue": "vue",
  ".svelte": "svelte",
  ".py": "python",
  ".rb": "ruby",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".kt": "kotlin",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".hpp": "cpp",
  ".cs": "csharp",
  ".php": "php",
  ".sh": "bash",
  ".zsh": "bash",
  ".bash": "bash",
  ".sql": "sql",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".prisma": "prisma",
};

const TEXT_EXTENSIONS = new Set([
  ...Object.keys(TEXT_MIME),
  ".jsx",
  ".mjs",
  ".cjs",
  ".scss",
  ".less",
  ".vue",
  ".svelte",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".c",
  ".h",
  ".cpp",
  ".cc",
  ".hpp",
  ".cs",
  ".php",
  ".sh",
  ".zsh",
  ".bash",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".env",
  ".gitignore",
  ".dockerignore",
  ".editorconfig",
  ".prettierrc",
  ".eslintrc",
  ".prisma",
  ".graphql",
  ".gql",
  ".proto",
  ".lock",
]);

export type WorkspaceTreeFile = {
  path: string;
  name: string;
  size: number;
};

export type WorkspaceTree = {
  dir: string;
  files: WorkspaceTreeFile[];
  truncated: boolean;
};

/** List files inside the working folder (skips dependency/build folders). Paths use forward slashes. */
export function listWorkspaceTree(input?: string | null): WorkspaceTree {
  const root = input && input.trim() ? resolveWorkingDir(input) : process.cwd();
  const files: WorkspaceTreeFile[] = [];
  let truncated = false;

  const walk = (current: string, depth: number) => {
    if (truncated || depth > 8) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    for (const entry of entries) {
      if (truncated) return;
      const abs = path.join(current, entry.name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        if (TREE_SKIP_DIRS.has(entry.name)) continue;
        if (entry.name === "backups" && depth > 0 && path.basename(current) === "data") continue;
        walk(abs, depth + 1);
      } else if (stat.isFile()) {
        if (files.length >= TREE_MAX_FILES) {
          truncated = true;
          return;
        }
        const rel = path.relative(root, abs).split(path.sep).join("/");
        files.push({ path: rel, name: entry.name, size: stat.size });
      }
    }
  };

  walk(root, 0);
  return { dir: root, files, truncated };
}

function resolveWorkspaceFilePath(dir: string | null | undefined, relPath: string): { root: string; abs: string } {
  const root = dir && dir.trim() ? resolveWorkingDir(dir) : process.cwd();
  const clean = String(relPath ?? "").trim();
  if (!clean) throw new Error("파일 경로가 비어 있습니다.");
  const abs = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(root, clean);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (abs !== root && !abs.startsWith(rootWithSep)) {
    throw new Error("작업 폴더 밖의 파일은 열 수 없습니다.");
  }
  return { root, abs };
}

function isProbablyBinary(buffer: Buffer): boolean {
  const len = Math.min(buffer.length, 4096);
  let control = 0;
  for (let i = 0; i < len; i++) {
    const b = buffer[i];
    if (b === 0) return true;
    if (b < 7 || (b > 13 && b < 32)) control += 1;
  }
  return len > 0 && control / len > 0.3;
}

export type WorkspaceFileKind = "markdown" | "code" | "text" | "image" | "pdf" | "binary";

export type WorkspaceFilePreview = {
  dir: string;
  path: string;
  name: string;
  kind: WorkspaceFileKind;
  language: string | null;
  size: number;
  mtime: string;
  text?: string;
  truncated?: boolean;
};

const MARKDOWN_EXTS = new Set([".md", ".mdx", ".markdown"]);

export function getWorkspaceFilePreview(dir: string | null | undefined, relPath: string): WorkspaceFilePreview {
  const { root, abs } = resolveWorkspaceFilePath(dir, relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`파일을 찾을 수 없습니다: ${relPath}`);
  }
  if (stat.isDirectory()) throw new Error("폴더가 아닌 파일 경로를 선택하세요.");
  if (!stat.isFile()) throw new Error("파일이 아닙니다.");

  const normalized = path.relative(root, abs).split(path.sep).join("/");
  const name = path.basename(abs);
  const ext = path.extname(name).toLowerCase();
  const lowerName = name.toLowerCase();

  let kind: WorkspaceFileKind;
  let language: string | null = null;
  if (IMAGE_MIME[ext]) {
    kind = "image";
  } else if (ext === ".pdf") {
    kind = "pdf";
  } else if (MARKDOWN_EXTS.has(ext)) {
    kind = "markdown";
    language = "markdown";
  } else if (CODE_LANGUAGES[ext]) {
    kind = "code";
    language = CODE_LANGUAGES[ext];
  } else if (TEXT_EXTENSIONS.has(ext) || lowerName.startsWith(".env") || lowerName === "license" || lowerName === "readme") {
    kind = "text";
  } else {
    kind = "binary";
  }

  const base: WorkspaceFilePreview = {
    dir: root,
    path: normalized,
    name,
    kind,
    language,
    size: stat.size,
    mtime: stat.mtime.toISOString(),
  };

  if (kind === "image" || kind === "pdf") return base;

  const bytesToRead = Math.min(stat.size, PREVIEW_MAX_BYTES);
  const buffer = Buffer.alloc(bytesToRead);
  if (bytesToRead > 0) {
    const fd = fs.openSync(abs, "r");
    try {
      fs.readSync(fd, buffer, 0, bytesToRead, 0);
    } finally {
      fs.closeSync(fd);
    }
  }

  if (kind === "binary") {
    if (isProbablyBinary(buffer)) return base;
    kind = "text";
  }

  let text = buffer.toString("utf8");
  const truncated = stat.size > bytesToRead || text.length > PREVIEW_MAX_CHARS;
  if (text.length > PREVIEW_MAX_CHARS) text = text.slice(0, PREVIEW_MAX_CHARS);
  return {
    ...base,
    kind,
    text,
    truncated,
  };
}

export type WorkspaceRawFile = {
  absPath: string;
  name: string;
  mime: string;
  size: number;
};

export function getWorkspaceRawFile(dir: string | null | undefined, relPath: string): WorkspaceRawFile {
  const { abs } = resolveWorkspaceFilePath(dir, relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`파일을 찾을 수 없습니다: ${relPath}`);
  }
  if (!stat.isFile()) throw new Error("파일이 아닙니다.");
  if (stat.size > 50_000_000) throw new Error("파일이 너무 큽니다 (50MB 초과).");
  const name = path.basename(abs);
  const ext = path.extname(name).toLowerCase();
  const mime = IMAGE_MIME[ext] ?? TEXT_MIME[ext] ?? (ext === ".pdf" ? "application/pdf" : "application/octet-stream");
  return { absPath: abs, name, mime, size: stat.size };
}
