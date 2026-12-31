import type { ToolTrace } from "./types";

function parseArgs(args: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(args || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function normalizeFilePath(raw: string | null | undefined): string | null {
  let value = String(raw ?? "").trim();
  if (!value) return null;
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith("`") && value.endsWith("`"))
  ) {
    value = value.slice(1, -1).trim();
  }
  if (!value || value.startsWith("/api/") || /^https?:\/\//i.test(value)) return null;
  value = value.replace(/\\/g, "/").replace(/^\.\//, "");
  if (value.length > 500) return null;
  return value;
}

function pathFromArgs(args: string): string | null {
  const parsed = parseArgs(args);
  if (!parsed) return null;
  for (const key of ["path", "file_path", "filePath", "filename", "file", "target_file"]) {
    const value = parsed[key];
    if (typeof value === "string") {
      const pathValue = normalizeFilePath(value);
      if (pathValue) return pathValue;
    }
  }
  return null;
}

/** Path of a file created or overwritten by a tool trace (write_file, Claude/Codex/Hermes write tools). */
export function writtenFilePath(tool: Pick<ToolTrace, "name" | "args" | "result">): string | null {
  if (tool.result.includes("승인하지 않았습니다")) return null;
  const match = tool.result.match(/파일에 저장했습니다:\s*(.+?)\s*\(\d[\d,]*\s*bytes\)/);
  if (match) return normalizeFilePath(match[1]);
  const name = tool.name.toLowerCase();
  const isWriteTool = /(write_file|writefile|create_file|save_file|edit_file|write_to_file|replace_in_file|\bwrite\b|\bcreate\b)/.test(
    name,
  );
  if (!isWriteTool || tool.result.startsWith("오류:")) return null;
  return pathFromArgs(tool.args);
}

/** Any workspace file referenced by a tool trace (including read_file / MCP file tools). */
export function toolFilePath(tool: Pick<ToolTrace, "name" | "args" | "result">): string | null {
  const written = writtenFilePath(tool);
  if (written) return written;
  if (tool.result.startsWith("오류:") || tool.result.includes("승인하지 않았습니다")) return null;
  if (/(read_file|readfile|view_file|open_file|get_file|file_read)/.test(tool.name.toLowerCase())) {
    return pathFromArgs(tool.args);
  }
  return null;
}
