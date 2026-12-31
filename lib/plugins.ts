import { randomUUID } from "node:crypto";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import {
  callMcpTool,
  closeMcpConnection,
  listMcpTools,
  type McpServerConfig,
  type McpTool,
} from "./mcp-client";

export type PluginRow = typeof schema.plugins.$inferSelect;

export type PluginToolSummary = {
  name: string;
  description: string;
};

export type PluginInfo = {
  id: string;
  name: string;
  slug: string;
  command: string;
  args: string[];
  envKeys: string[];
  enabled: boolean;
  toolCount: number;
  tools: PluginToolSummary[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ExposedPluginTool = {
  exposedName: string;
  pluginId: string;
  pluginName: string;
  originalName: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type PluginInput = {
  name?: string;
  command: string;
  args?: string[] | string;
  env?: Record<string, string> | string;
  enabled?: boolean;
};

type PluginToolMapping = {
  pluginId: string;
  pluginName: string;
  originalName: string;
};

type GlobalPluginMap = {
  __kibonPluginToolMap?: Map<string, PluginToolMapping>;
};
const globalPluginMap = globalThis as unknown as GlobalPluginMap;
const toolMap = (globalPluginMap.__kibonPluginToolMap ??= new Map<string, PluginToolMapping>());

export function parsePluginArgs(input: string[] | string | undefined | null): string[] {
  if (Array.isArray(input)) return input.map((v) => String(v));
  const raw = String(input ?? "").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.map((v) => String(v));
    } catch {
      // fall through to shell-like splitting
    }
  }
  const args: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    args.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return args;
}

export function parsePluginEnv(input: Record<string, string> | string | undefined | null): Record<string, string> {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(input)) {
      const k = key.trim();
      if (k) out[k] = String(value);
    }
    return out;
  }
  const out: Record<string, string> = {};
  for (const line of String(input ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return slug || "mcp";
}

function uniqueSlug(base: string, excludeId?: string): string {
  let candidate = base;
  let n = 1;
  for (;;) {
    const existing = db
      .select()
      .from(schema.plugins)
      .where(eq(schema.plugins.slug, candidate))
      .all()
      .find((row) => row.id !== excludeId);
    if (!existing) return candidate;
    n += 1;
    candidate = `${base.slice(0, 22)}_${n}`;
  }
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function pluginConfigOf(row: PluginRow): McpServerConfig {
  const args = parseJson<unknown>(row.args, []);
  const env = parseJson<unknown>(row.env, {});
  return {
    id: row.id,
    name: row.name,
    command: row.command,
    args: Array.isArray(args) ? args.map((v) => String(v)) : [],
    env:
      env && typeof env === "object" && !Array.isArray(env)
        ? Object.fromEntries(Object.entries(env as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
        : {},
  };
}

export function listPluginRows(): PluginRow[] {
  return db.select().from(schema.plugins).orderBy(asc(schema.plugins.createdAt)).all();
}

export function toPluginInfo(
  row: PluginRow,
  extra?: { tools?: PluginToolSummary[]; error?: string | null },
): PluginInfo {
  const args = parseJson<unknown>(row.args, []);
  const env = parseJson<unknown>(row.env, {});
  const tools = extra?.tools ?? [];
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    command: row.command,
    args: Array.isArray(args) ? args.map(String) : [],
    envKeys:
      env && typeof env === "object" && !Array.isArray(env) ? Object.keys(env as Record<string, unknown>) : [],
    enabled: row.enabled,
    toolCount: tools.length,
    tools,
    error: extra?.error ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function validateCommand(command: string): string {
  const clean = command.trim();
  if (!clean) throw new Error("MCP 서버 명령(command)을 입력하세요.");
  if (clean.length > 500) throw new Error("명령이 너무 깁니다.");
  return clean;
}

export function createPlugin(input: PluginInput): PluginRow {
  const command = validateCommand(input.command);
  const name = (input.name?.trim() || path.basename(command)).slice(0, 60) || "MCP 서버";
  const args = parsePluginArgs(input.args);
  const env = parsePluginEnv(input.env);
  const slug = uniqueSlug(slugify(name));
  const now = new Date();
  const row: PluginRow = {
    id: randomUUID(),
    name,
    slug,
    command,
    args: JSON.stringify(args),
    env: JSON.stringify(env),
    enabled: input.enabled !== false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(schema.plugins).values(row).run();
  return row;
}

export function getPluginRow(id: string): PluginRow | undefined {
  return db.select().from(schema.plugins).where(eq(schema.plugins.id, id)).get();
}

export function updatePlugin(
  id: string,
  patch: Partial<PluginInput> & { enabled?: boolean; slug?: string },
): PluginRow | null {
  const existing = getPluginRow(id);
  if (!existing) return null;
  const update: Partial<typeof schema.plugins.$inferInsert> = { updatedAt: new Date() };
  if (patch.command !== undefined) update.command = validateCommand(patch.command);
  if (patch.args !== undefined) update.args = JSON.stringify(parsePluginArgs(patch.args));
  if (patch.env !== undefined) update.env = JSON.stringify(parsePluginEnv(patch.env));
  if (patch.enabled !== undefined) update.enabled = Boolean(patch.enabled);
  if (patch.name !== undefined && patch.name.trim()) {
    update.name = patch.name.trim().slice(0, 60);
    update.slug = uniqueSlug(slugify(update.name), id);
  }
  db.update(schema.plugins).set(update).where(eq(schema.plugins.id, id)).run();
  closeMcpConnection(id);
  return getPluginRow(id) ?? null;
}

export function deletePlugin(id: string): boolean {
  closeMcpConnection(id);
  const existing = getPluginRow(id);
  if (!existing) return false;
  db.delete(schema.plugins).where(eq(schema.plugins.id, id)).run();
  return true;
}

/** List plugins and probe their local MCP servers for status/tool counts. */
export async function listPluginsWithStatus(): Promise<PluginInfo[]> {
  const rows = listPluginRows();
  return Promise.all(
    rows.map(async (row) => {
      if (!row.enabled) return toPluginInfo(row, { tools: [], error: null });
      try {
        const tools = await listMcpTools(pluginConfigOf(row));
        return toPluginInfo(row, {
          tools: tools.map((t) => ({ name: t.name, description: t.description })),
          error: null,
        });
      } catch (error) {
        return toPluginInfo(row, {
          tools: [],
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }),
  );
}

function sanitizeToolPart(value: string): string {
  const sanitized = value.replace(/[^A-Za-z0-9_-]/g, "_").replace(/^_+|_+$/g, "");
  return sanitized || "tool";
}

function normalizeInputSchema(schemaValue: Record<string, unknown>): Record<string, unknown> {
  if (!schemaValue || typeof schemaValue !== "object" || Array.isArray(schemaValue)) {
    return { type: "object", properties: {} };
  }
  return { type: "object", ...schemaValue };
}

function stablePluginSort(a: PluginRow, b: PluginRow): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
}

/** List tools from all enabled local MCP servers, namespaced so model tool names stay valid. */
export async function getEnabledPluginTools(): Promise<ExposedPluginTool[]> {
  const rows = listPluginRows()
    .filter((row) => row.enabled)
    .sort(stablePluginSort);
  const results = await Promise.all(
    rows.map(async (row) => {
      try {
        const tools = await listMcpTools(pluginConfigOf(row));
        return { row, tools };
      } catch {
        return { row, tools: [] as McpTool[] };
      }
    }),
  );

  const exposed: ExposedPluginTool[] = [];
  const nextMap = new Map<string, PluginToolMapping>();
  const usedNames = new Set<string>(builtinNameSet);
  for (const { row, tools } of results) {
    const pluginSlug = sanitizeToolPart(row.slug).slice(0, 24);
    for (const tool of tools) {
      const toolPart = sanitizeToolPart(tool.name);
      let exposedName = `${pluginSlug}__${toolPart}`;
      if (exposedName.length > 64) exposedName = exposedName.slice(0, 64);
      let suffix = 2;
      const base = exposedName;
      while (usedNames.has(exposedName)) {
        const tail = `_${suffix++}`;
        exposedName = `${base.slice(0, 64 - tail.length)}${tail}`;
      }
      usedNames.add(exposedName);
      nextMap.set(exposedName, { pluginId: row.id, pluginName: row.name, originalName: tool.name });
      exposed.push({
        exposedName,
        pluginId: row.id,
        pluginName: row.name,
        originalName: tool.name,
        description: tool.description
          ? `[${row.name}] ${tool.description}`
          : `${row.name} MCP 도구: ${tool.name}`,
        inputSchema: normalizeInputSchema(tool.inputSchema),
      });
    }
  }
  toolMap.clear();
  for (const [key, value] of nextMap) toolMap.set(key, value);
  return exposed;
}

const builtinNameSet = new Set<string>();

/** Register built-in tool names so plugin tools never shadow them. */
export function reserveToolNames(names: string[]): void {
  for (const name of names) builtinNameSet.add(name);
}

export async function runPluginTool(
  exposedName: string,
  rawArgs: unknown,
): Promise<{ args: string; result: string }> {
  let argsText = "";
  let args: Record<string, unknown> = {};
  if (typeof rawArgs === "string") {
    argsText = rawArgs;
    try {
      const parsed = JSON.parse(rawArgs || "{}") as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
    } catch {
      // keep empty args
    }
  } else if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    args = rawArgs as Record<string, unknown>;
    argsText = JSON.stringify(args);
  }
  argsText = argsText || "{}";

  let mapping = toolMap.get(exposedName);
  if (!mapping) {
    await getEnabledPluginTools();
    mapping = toolMap.get(exposedName);
  }
  if (!mapping) return { args: argsText, result: `알 수 없는 도구: ${exposedName}` };
  const row = getPluginRow(mapping.pluginId);
  if (!row) return { args: argsText, result: `오류: 플러그인을 찾을 수 없습니다 (${mapping.pluginName}).` };
  try {
    const result = await callMcpTool(pluginConfigOf(row), mapping.originalName, args);
    if (result.isError) {
      const text = result.text || "도구 실행 실패";
      return { args: argsText, result: text.startsWith("오류:") ? text : `오류: ${text}` };
    }
    return { args: argsText, result: result.text || "(결과 없음)" };
  } catch (error) {
    return {
      args: argsText,
      result: `오류: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
