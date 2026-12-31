#!/usr/bin/env node
/**
 * Tiny MCP stdio server that exposes Kibon Chat's tools to the local Claude Code CLI.
 * Tool definitions and execution live in the Next.js app (GET/POST /api/tools).
 */
import readline from "node:readline";

const APP_URL = (process.env.KIBON_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const toolContext = {
  imageBackend: process.env.KIBON_IMAGE_BACKEND || "filter",
  imageEndpoint: process.env.KIBON_IMAGE_ENDPOINT || "",
  imageModel: process.env.KIBON_IMAGE_MODEL || "",
  lastImage: process.env.KIBON_LAST_IMAGE || "",
  workingDir: process.env.KIBON_WORKING_DIR || "",
  sessionId: process.env.KIBON_SESSION_ID || "",
};

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let toolsPromise = null;
async function loadTools() {
  if (!toolsPromise) {
    toolsPromise = fetch(`${APP_URL}/api/tools`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { tools: [] }))
      .then((data) => (Array.isArray(data?.tools) ? data.tools : []))
      .catch(() => []);
  }
  return toolsPromise;
}

async function callTool(name, args) {
  const res = await fetch(`${APP_URL}/api/tools`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, args: args ?? {}, ...toolContext }),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON error response
  }
  if (!res.ok) {
    throw new Error(data?.error || text || `도구 실행 실패 (${res.status})`);
  }
  return String(data?.result ?? data?.error ?? "");
}

async function handle(message) {
  const { id, method, params } = message;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "kibon", version: "1.0.0" },
      },
    });
    return;
  }
  if (method === "notifications/initialized" || method === "initialized") return;
  if (method === "ping") {
    if (id !== undefined) send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    const tools = await loadTools();
    send({ jsonrpc: "2.0", id, result: { tools } });
    return;
  }
  if (method === "tools/call") {
    const name = String(params?.name || "");
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    try {
      const result = await callTool(name, args);
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: result }] },
      });
    } catch (error) {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        },
      });
    }
    return;
  }
  if (id !== undefined) {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin });
let chain = Promise.resolve();
rl.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  chain = chain.then(() => handle(message)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
  });
});
