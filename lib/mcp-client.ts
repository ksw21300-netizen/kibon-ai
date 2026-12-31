import { spawn, type ChildProcessByStdio } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";

export type McpServerConfig = {
  /** Stable key for pooling connections (plugin id). */
  id: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
};

export type McpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpToolCallResult = {
  text: string;
  isError: boolean;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
};

type StdioChild = ChildProcessByStdio<Writable, Readable, Readable>;

type McpConnection = {
  key: string;
  fingerprint: string;
  serverName: string;
  child: StdioChild;
  cwd: string;
  pending: Map<number, Pending>;
  nextId: number;
  buffer: string;
  stderr: string;
  closed: boolean;
  tools?: McpTool[];
  toolsLoading?: Promise<McpTool[]>;
  idleTimer: ReturnType<typeof setTimeout> | null;
  killTimer: ReturnType<typeof setTimeout> | null;
  initialized: Promise<void>;
};

const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
const DEFAULT_LIST_TIMEOUT_MS = 5_000;
const DEFAULT_CALL_TIMEOUT_MS = 120_000;
const IDLE_CLOSE_MS = 5 * 60_000;

type GlobalMcp = {
  __kibonMcpPool?: Map<string, McpConnection>;
};
const globalMcp = globalThis as unknown as GlobalMcp;
const pool = (globalMcp.__kibonMcpPool ??= new Map<string, McpConnection>());

function fingerprintOf(config: McpServerConfig): string {
  return JSON.stringify({
    command: config.command,
    args: config.args,
    env: config.env,
    cwd: config.cwd ?? "",
    name: config.name,
  });
}

function buildEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const home = os.homedir();
  const prepend = [
    path.join(home, ".local", "bin"),
    path.join(home, ".bun", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  const currentPath = process.env.PATH ?? "";
  const parts = [...prepend, ...currentPath.split(path.delimiter)].filter((p, i, arr) => p && arr.indexOf(p) === i);
  return { ...process.env, ...extra, PATH: parts.join(path.delimiter) };
}

function writeMessage(conn: McpConnection, message: Record<string, unknown>): void {
  if (conn.closed || conn.child.stdin.destroyed) throw new Error(`${conn.serverName} MCP 서버와 연결이 끊어졌습니다.`);
  conn.child.stdin.write(`${JSON.stringify(message)}\n`);
}

function clearIdle(conn: McpConnection): void {
  if (conn.idleTimer) {
    clearTimeout(conn.idleTimer);
    conn.idleTimer = null;
  }
}

function scheduleIdle(conn: McpConnection): void {
  clearIdle(conn);
  conn.idleTimer = setTimeout(() => {
    if (conn.pending.size === 0 && !conn.closed) closeConnection(conn);
  }, IDLE_CLOSE_MS);
  conn.idleTimer.unref?.();
}

function closeConnection(conn: McpConnection): void {
  if (conn.closed) return;
  conn.closed = true;
  clearIdle(conn);
  for (const [id, pending] of conn.pending) {
    clearTimeout(pending.timer);
    pending.reject(new Error(`${conn.serverName} MCP 서버 연결이 종료되었습니다.`));
    conn.pending.delete(id);
  }
  try {
    conn.child.stdin.end();
  } catch {
    // already closed
  }
  try {
    conn.child.kill("SIGTERM");
  } catch {
    // already exited
  }
  if (!conn.killTimer) {
    conn.killTimer = setTimeout(() => {
      try {
        conn.child.kill("SIGKILL");
      } catch {
        // already exited
      }
    }, 1500);
    conn.killTimer.unref?.();
  }
  if (pool.get(conn.key) === conn) pool.delete(conn.key);
}

export function closeMcpConnection(key: string): void {
  const conn = pool.get(key);
  if (conn) closeConnection(conn);
}

export function closeAllMcpConnections(): void {
  for (const conn of [...pool.values()]) closeConnection(conn);
}

function rejectPending(conn: McpConnection, message: string): void {
  for (const [id, pending] of conn.pending) {
    clearTimeout(pending.timer);
    pending.reject(new Error(message));
    conn.pending.delete(id);
  }
}

function handleServerRequest(conn: McpConnection, message: Record<string, unknown>): void {
  const id = message.id;
  const method = typeof message.method === "string" ? message.method : "";
  let result: Record<string, unknown> = {};
  if (method === "ping") result = {};
  else if (method === "roots/list") {
    result = { roots: [{ uri: pathToFileURL(conn.cwd).href, name: "kibon" }] };
  } else if (method === "sampling/createMessage") {
    result = { role: "assistant", content: { type: "text", text: "" }, model: "kibon-chat", stopReason: "endTurn" };
  }
  try {
    writeMessage(conn, { jsonrpc: "2.0", id, result });
  } catch {
    // connection closed
  }
}

function handleLine(conn: McpConnection, line: string): void {
  if (!line.trim()) return;
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  const method = typeof message.method === "string" ? message.method : "";
  const id = message.id;
  if (id !== undefined && !method) {
    const numericId = Number(id);
    const pending = conn.pending.get(numericId);
    if (!pending) return;
    conn.pending.delete(numericId);
    clearTimeout(pending.timer);
    const error = message.error as { message?: unknown; code?: unknown } | undefined;
    if (error) {
      pending.reject(new Error(String(error.message ?? `${pending.method} 오류`)));
    } else {
      pending.resolve(message.result);
    }
    return;
  }
  if (method && id !== undefined) {
    handleServerRequest(conn, message);
    return;
  }
  if (method === "notifications/tools/list_changed") {
    conn.tools = undefined;
  }
}

function request(
  conn: McpConnection,
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number,
): Promise<unknown> {
  if (conn.closed) return Promise.reject(new Error(`${conn.serverName} MCP 서버와 연결이 끊어졌습니다.`));
  clearIdle(conn);
  const id = conn.nextId++;
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.pending.delete(id);
      reject(new Error(`${conn.serverName} MCP 서버 응답 시간이 초과되었습니다 (${method}).`));
    }, timeoutMs);
    timer.unref?.();
    conn.pending.set(id, { resolve, reject, timer, method });
    try {
      writeMessage(conn, { jsonrpc: "2.0", id, method, params });
    } catch (error) {
      clearTimeout(timer);
      conn.pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function openConnection(config: McpServerConfig): McpConnection {
  const fingerprint = fingerprintOf(config);
  const child = spawn(config.command, config.args, {
    cwd: config.cwd || process.cwd(),
    env: buildEnv(config.env),
    stdio: ["pipe", "pipe", "pipe"],
  });
  const conn: McpConnection = {
    key: config.id,
    fingerprint,
    serverName: config.name || config.command,
    child,
    cwd: config.cwd || process.cwd(),
    pending: new Map(),
    nextId: 1,
    buffer: "",
    stderr: "",
    closed: false,
    idleTimer: null,
    killTimer: null,
    initialized: Promise.resolve(),
  };
  pool.set(conn.key, conn);

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    conn.buffer += chunk;
    let nl: number;
    while ((nl = conn.buffer.indexOf("\n")) !== -1) {
      handleLine(conn, conn.buffer.slice(0, nl));
      conn.buffer = conn.buffer.slice(nl + 1);
    }
  });
  child.stderr.on("data", (chunk: string) => {
    conn.stderr = `${conn.stderr}${chunk}`.slice(-4000);
  });
  child.stdin.on("error", () => {});
  child.on("error", (error) => {
    const detail = /ENOENT/i.test(error.message)
      ? `명령을 찾을 수 없습니다: ${config.command}`
      : error.message;
    if (!conn.closed) {
      conn.closed = true;
      clearIdle(conn);
      rejectPending(conn, `${conn.serverName}: ${detail}`);
      if (pool.get(conn.key) === conn) pool.delete(conn.key);
    }
  });
  child.on("close", (code) => {
    if (conn.closed) return;
    conn.closed = true;
    clearIdle(conn);
    const tail = conn.stderr.trim().split("\n").slice(-3).join(" ").slice(-300);
    const detail = tail || (code !== null ? `종료 코드 ${code}` : "서버가 종료되었습니다.");
    rejectPending(conn, `${conn.serverName} MCP 서버 오류: ${detail}`);
    if (pool.get(conn.key) === conn) pool.delete(conn.key);
  });

  conn.initialized = (async () => {
    try {
      await request(
        conn,
        "initialize",
        {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "kibon-chat", version: "1.0.0" },
        },
        DEFAULT_CONNECT_TIMEOUT_MS,
      );
      writeMessage(conn, { jsonrpc: "2.0", method: "notifications/initialized" });
    } catch (error) {
      closeConnection(conn);
      throw error;
    }
  })();
  return conn;
}

async function getConnection(config: McpServerConfig): Promise<McpConnection> {
  const key = config.id;
  const existing = pool.get(key);
  if (existing && !existing.closed && existing.fingerprint === fingerprintOf(config)) {
    await existing.initialized;
    return existing;
  }
  if (existing) closeConnection(existing);
  const conn = openConnection(config);
  await conn.initialized;
  return conn;
}

function normalizeTools(result: unknown): McpTool[] {
  const rawTools = (result as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(rawTools)) return [];
  const tools: McpTool[] = [];
  for (const item of rawTools) {
    if (!item || typeof item !== "object") continue;
    const t = item as { name?: unknown; description?: unknown; inputSchema?: unknown };
    if (typeof t.name !== "string" || !t.name.trim()) continue;
    const inputSchema =
      t.inputSchema && typeof t.inputSchema === "object" && !Array.isArray(t.inputSchema)
        ? (t.inputSchema as Record<string, unknown>)
        : { type: "object", properties: {} };
    tools.push({
      name: t.name.trim(),
      description: typeof t.description === "string" ? t.description.trim() : "",
      inputSchema,
    });
  }
  return tools;
}

export async function listMcpTools(config: McpServerConfig, options?: { force?: boolean }): Promise<McpTool[]> {
  const conn = await getConnection(config);
  if (!options?.force && conn.tools) {
    scheduleIdle(conn);
    return conn.tools;
  }
  if (conn.toolsLoading) return conn.toolsLoading;
  conn.toolsLoading = (async () => {
    const all: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await request(conn, "tools/list", cursor ? { cursor } : {}, DEFAULT_LIST_TIMEOUT_MS);
      all.push(...normalizeTools(result));
      const next = (result as { nextCursor?: unknown } | null)?.nextCursor;
      cursor = typeof next === "string" && next ? next : undefined;
      if (!cursor) break;
    }
    conn.tools = all;
    return all;
  })();
  try {
    const tools = await conn.toolsLoading;
    scheduleIdle(conn);
    return tools;
  } catch (error) {
    // A failed list attempt should not poison later requests.
    if (!conn.closed) closeMcpConnection(conn.key);
    throw error;
  } finally {
    conn.toolsLoading = undefined;
  }
}

function extractToolText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const r = result as { content?: unknown; structuredContent?: unknown };
  const parts: string[] = [];
  if (Array.isArray(r.content)) {
    for (const part of r.content) {
      if (typeof part === "string") {
        parts.push(part);
        continue;
      }
      if (!part || typeof part !== "object") continue;
      const p = part as { type?: unknown; text?: unknown; mimeType?: unknown; resource?: unknown; data?: unknown };
      if (p.type === "text" || typeof p.text === "string") {
        if (typeof p.text === "string") parts.push(p.text);
      } else if (p.type === "image") {
        parts.push(`[이미지${typeof p.mimeType === "string" ? ` ${p.mimeType}` : ""}]`);
      } else if (p.type === "resource" && p.resource && typeof p.resource === "object") {
        const res = p.resource as { text?: unknown; uri?: unknown };
        parts.push(typeof res.text === "string" ? res.text : typeof res.uri === "string" ? res.uri : "[리소스]");
      } else if (typeof p.data === "string") {
        parts.push(`[${String(p.type ?? "데이터")}]`);
      } else {
        parts.push(JSON.stringify(part));
      }
    }
  }
  if (parts.length === 0 && r.structuredContent != null) {
    try {
      parts.push(JSON.stringify(r.structuredContent));
    } catch {
      // ignore
    }
  }
  return parts.filter(Boolean).join("\n");
}

export async function callMcpTool(
  config: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  options?: { timeoutMs?: number },
): Promise<McpToolCallResult> {
  const conn = await getConnection(config);
  try {
    const result = await request(
      conn,
      "tools/call",
      { name: toolName, arguments: args },
      options?.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    scheduleIdle(conn);
    const isError = Boolean((result as { isError?: unknown } | null)?.isError);
    const text = extractToolText(result).trim();
    return { text: text || (isError ? "도구 실행 실패" : ""), isError };
  } catch (error) {
    if (!conn.closed) scheduleIdle(conn);
    throw error;
  }
}
