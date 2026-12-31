import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(exec);
import { editImage, IMAGE_PRESETS, type ImageEditBackend } from "./image-edit";

export type ToolDef = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export const TOOL_DEFINITIONS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "get_current_time",
      description: "Get the current local date and time of the user's computer.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate",
      description: "Evaluate a basic arithmetic expression (numbers, + - * / ( ) % ^).",
      parameters: {
        type: "object",
        properties: {
          expression: { type: "string", description: "Arithmetic expression, e.g. (12.5 * 4) / 3" },
        },
        required: ["expression"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read a UTF-8 text file inside the user's project folder. Use relative paths like 'package.json' or 'lib/types.ts'.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Path relative to the project root" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_directory",
      description: "List files and folders inside the user's project folder.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Directory relative to the project root (default: .)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a UTF-8 text file inside the working folder. Use relative paths like 'notes.md' or 'src/app.ts'.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Path relative to the working folder" },
          content: { type: "string", description: "Full text content to write" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run a shell command in the working folder (macOS zsh) and return its output. Use for builds, tests, git status, listing files, etc.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to run" },
          timeoutMs: { type: "number", description: "Timeout in milliseconds (default 30000, max 120000)" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_image",
      description:
        "Retouch, enhance or stylize an image the user attached (photo filters via Pillow; optionally a local image-edit model). " +
        "Use when the user asks to edit/retouch/stylize a photo. Presets: " +
        "tough (dramatic tough look; '터프하게' -> tough), dramatic, vivid, warm, cool, bw, vintage, soft, clean. " +
        "Fine adjustments: brightness/contrast/saturation/sharpness (multipliers, 1 = unchanged), warmth (-0.5..0.5), " +
        "vignette (0..0.8), grain (0..30), fade (0..0.4), grayscale. " +
        "Always include the returned Markdown image (![...](/api/uploads/...)) in the final answer.",
      parameters: {
        type: "object",
        properties: {
          image: { type: "string", description: "Attached image file name or /api/uploads/... URL" },
          preset: { type: "string", enum: [...IMAGE_PRESETS], description: "Preset look. '터프하게' => tough" },
          prompt: { type: "string", description: "Optional instruction for a local image-edit model" },
          brightness: { type: "number", description: "0.4..1.6 (1 = unchanged)" },
          contrast: { type: "number", description: "0.4..2.0 (1 = unchanged)" },
          saturation: { type: "number", description: "0..2.0 (1 = unchanged, 0 = grayscale)" },
          sharpness: { type: "number", description: "0.3..3.0 (1 = unchanged)" },
          warmth: { type: "number", description: "-0.5..0.5 (0 = neutral, + warm, - cool)" },
          vignette: { type: "number", description: "0..0.8" },
          grain: { type: "number", description: "0..30" },
          fade: { type: "number", description: "0..0.4" },
          grayscale: { type: "boolean", description: "Convert to black & white" },
        },
        required: ["image"],
      },
    },
  },
];

export function calculate(expression: string): string {
  const expr = String(expression ?? "")
    .replace(/\s+/g, "")
    .replace(/[×x]/g, "*")
    .replace(/÷/g, "/")
    .replace(/\^/g, "**");
  if (!expr || expr.length > 200 || !/^[0-9+\-*/().%*]+$/.test(expr)) {
    throw new Error("지원하지 않는 수식입니다.");
  }
  const value: unknown = Function(`"use strict"; return (${expr});`)();
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("계산 결과가 올바르지 않습니다.");
  return String(value);
}

function resolveInsideRoot(relPath: string, root: string): string {
  const resolved = path.resolve(root, relPath || ".");
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(rootWithSep)) {
    throw new Error("프로젝트 폴더 밖의 경로는 접근할 수 없습니다.");
  }
  return resolved;
}

export function readWorkspaceFile(relPath: string, root = process.cwd(), maxChars = 20000): string {
  const resolved = resolveInsideRoot(relPath, root);
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) throw new Error("폴더입니다. 파일 경로를 주세요.");
  if (stat.size > 2_000_000) throw new Error("파일이 너무 큽니다 (2MB 초과).");
  const text = fs.readFileSync(resolved, "utf8");
  if (text.length > maxChars) return `${text.slice(0, maxChars)}\n…(생략)`;
  return text;
}

export function writeWorkspaceFile(relPath: string, content: string, root = process.cwd()): string {
  const cleanPath = String(relPath ?? "").trim();
  if (!cleanPath) throw new Error("파일 경로를 입력하세요.");
  if (content.length > 600_000) throw new Error("파일 내용이 너무 큽니다 (60만자 초과).");
  const resolved = resolveInsideRoot(cleanPath, root);
  const existing = fs.existsSync(resolved) ? fs.statSync(resolved) : null;
  if (existing?.isDirectory()) throw new Error("폴더입니다. 파일 경로를 주세요.");
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, content, "utf8");
  const relative = path.relative(root, resolved) || cleanPath;
  return `파일에 저장했습니다: ${relative} (${Buffer.byteLength(content, "utf8")} bytes)`;
}

export function listWorkspaceDirectory(relDir = ".", root = process.cwd()): string {
  const resolved = resolveInsideRoot(relDir || ".", root);
  const entries = fs.readdirSync(resolved, { withFileTypes: true });
  const skip = new Set(["node_modules", ".next", ".git"]);
  const lines: string[] = [];
  for (const entry of entries.slice(0, 150)) {
    if (skip.has(entry.name)) continue;
    lines.push(entry.isDirectory() ? `${entry.name}/` : entry.name);
  }
  return lines.length ? lines.join("\n") : "(비어 있음)";
}

export type ToolRunResult = { args: string; result: string };

export type ToolContext = {
  root?: string;
  sessionId?: string;
  source?: string;
  uploadsDir?: string;
  imageBackend?: ImageEditBackend;
  imageEndpoint?: string;
  imageModel?: string;
  /** Most recent attached image URL; fallback target for edit_image. */
  lastImage?: string;
};

function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

/** Execute a tool call from the model. `rawArgs` may be a JSON string or object. */
export async function runTool(
  name: string,
  rawArgs: unknown,
  context?: string | ToolContext,
): Promise<ToolRunResult> {
  const ctx: ToolContext = typeof context === "string" ? { root: context } : (context ?? {});
  const root = ctx.root ?? process.cwd();
  let args: Record<string, unknown> = {};
  let argsText = "";
  if (typeof rawArgs === "string") {
    argsText = rawArgs;
    try {
      const parsed = JSON.parse(rawArgs || "{}");
      if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
    } catch {
      // keep empty args
    }
  } else if (rawArgs && typeof rawArgs === "object") {
    args = rawArgs as Record<string, unknown>;
    argsText = JSON.stringify(args);
  }
  argsText = argsText || "{}";

  try {
    switch (name) {
      case "get_current_time": {
        const now = new Date();
        return { args: argsText, result: `${now.toLocaleString("ko-KR")} (${now.toISOString()})` };
      }
      case "calculate":
        return { args: argsText, result: calculate(String(args.expression ?? "")) };
      case "read_file":
        return { args: argsText, result: readWorkspaceFile(String(args.path ?? ""), root) };
      case "list_directory":
        return { args: argsText, result: listWorkspaceDirectory(String(args.path ?? "."), root) };
      case "write_file":
        return {
          args: argsText,
          result: writeWorkspaceFile(String(args.path ?? ""), String(args.content ?? ""), root),
        };
      case "run_command": {
        const command = String(args.command ?? "").trim();
        if (!command) throw new Error("실행할 명령을 입력하세요.");
        const timeout = Math.min(120_000, Math.max(500, Number(args.timeoutMs ?? 30_000) || 30_000));
        try {
          const { stdout, stderr } = await execAsync(command, {
            cwd: root,
            timeout,
            maxBuffer: 512 * 1024,
            shell: "/bin/zsh",
            env: { ...process.env, TERM: "dumb" },
          });
          const output = [stdout, stderr].filter(Boolean).join("\n").trim();
          return { args: argsText, result: (output || "(출력 없음)").slice(0, 12_000) };
        } catch (error) {
          const e = error as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean; message?: string; signal?: string };
          const output = [e.stdout, e.stderr].filter(Boolean).join("\n").trim();
          const code = e.code ?? (e.killed ? "timeout" : "error");
          const suffix = output ? `\n${output.slice(0, 11_000)}` : e.message ? `\n${e.message}` : "";
          return { args: argsText, result: `명령 실패 (exit ${code})${suffix}` };
        }
      }
      case "edit_image": {
        const edited = await editImage(String(args.image ?? ""), {
          preset: typeof args.preset === "string" ? args.preset : undefined,
          prompt: typeof args.prompt === "string" ? args.prompt : undefined,
          brightness: num(args.brightness),
          contrast: num(args.contrast),
          saturation: num(args.saturation),
          sharpness: num(args.sharpness),
          warmth: num(args.warmth),
          vignette: num(args.vignette),
          grain: num(args.grain),
          fade: num(args.fade),
          grayscale: args.grayscale === true,
          backend: ctx.imageBackend ?? "filter",
          endpoint: ctx.imageEndpoint,
          model: ctx.imageModel,
          uploadsDir: ctx.uploadsDir ?? path.join(root, "data", "uploads"),
          root,
          fallbackImage: ctx.lastImage,
        });
        const engineLabel = edited.engine === "local" ? "로컬 이미지 모델" : "필터(Pillow)";
        const lines = [
          `이미지 편집 완료 (엔진: ${engineLabel}${edited.preset && edited.preset !== "none" ? `, 프리셋: ${edited.preset}` : ""})`,
          edited.note ? `참고: ${edited.note}` : "",
          edited.applied ? `적용값(JSON): ${JSON.stringify(edited.applied)}` : "",
          edited.width && edited.height ? `크기: ${edited.width}x${edited.height}` : "",
          `결과 URL: ${edited.url}`,
          `Markdown: ![편집된 이미지](${edited.url})`,
          "최종 답변에 위 Markdown 이미지를 그대로 포함해 사용자에게 보여주세요.",
        ].filter(Boolean);
        return { args: argsText, result: lines.join("\n") };
      }
      default:
        return { args: argsText, result: `알 수 없는 도구: ${name}` };
    }
  } catch (error) {
    return { args: argsText, result: `오류: ${error instanceof Error ? error.message : String(error)}` };
  }
}
