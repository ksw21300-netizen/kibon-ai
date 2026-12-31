import fs from "node:fs";
import path from "node:path";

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

/** Execute a tool call from the model. `rawArgs` may be a JSON string or object. */
export function runTool(name: string, rawArgs: unknown, root = process.cwd()): ToolRunResult {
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
      default:
        return { args: argsText, result: `알 수 없는 도구: ${name}` };
    }
  } catch (error) {
    return { args: argsText, result: `오류: ${error instanceof Error ? error.message : String(error)}` };
  }
}
