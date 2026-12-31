import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let tmpDir = "";
let fakeScript = "";
let pluginLib: typeof import("@/lib/plugins");
let mcpLib: typeof import("@/lib/mcp-client");
let pluginsRoute: typeof import("@/app/api/plugins/route");
let pluginIdRoute: typeof import("@/app/api/plugins/[id]/route");
let toolsRoute: typeof import("@/app/api/tools/route");
let prevDb: string | undefined;

const fakeMcp = `#!/usr/bin/env node
const NL = String.fromCharCode(10);
let buf = "";
const send = (o) => process.stdout.write(JSON.stringify(o) + NL);
const tools = [
  { name: "echo", description: "Echo a message", inputSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } },
  { name: "add", description: "Add two numbers", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } },
  { name: "env", description: "Read env", inputSchema: { type: "object", properties: {} } },
  { name: "fail", description: "Always fails", inputSchema: { type: "object", properties: {} } }
];
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf(NL)) !== -1) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.method === "initialize") {
      send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1.0.0" } } });
    } else if (msg.method === "notifications/initialized") {
      // no response
    } else if (msg.method === "tools/list") {
      send({ jsonrpc: "2.0", id: msg.id, result: { tools } });
    } else if (msg.method === "tools/call") {
      const name = msg.params && msg.params.name;
      const args = (msg.params && msg.params.arguments) || {};
      let result;
      if (name === "echo") result = { content: [{ type: "text", text: String(args.message || "") }] };
      else if (name === "add") result = { content: [{ type: "text", text: String(Number(args.a) + Number(args.b)) }] };
      else if (name === "env") result = { content: [{ type: "text", text: String(process.env.MCP_TEST_VALUE || "") }] };
      else if (name === "fail") result = { content: [{ type: "text", text: "boom" }], isError: true };
      else result = { content: [{ type: "text", text: "unknown" }], isError: true };
      send({ jsonrpc: "2.0", id: msg.id, result });
    } else if (msg.id !== undefined) {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  }
});
process.stdin.on("end", () => process.exit(0));
setTimeout(() => process.exit(0), 15000);
`;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-plugins-"));
  prevDb = process.env.CHAT_DB_PATH;
  process.env.CHAT_DB_PATH = path.join(tmpDir, "chat.db");
  fakeScript = path.join(tmpDir, "fake-mcp.cjs");
  fs.writeFileSync(fakeScript, fakeMcp, { mode: 0o755 });
  pluginLib = await import("@/lib/plugins");
  mcpLib = await import("@/lib/mcp-client");
  pluginsRoute = await import("@/app/api/plugins/route");
  pluginIdRoute = await import("@/app/api/plugins/[id]/route");
  toolsRoute = await import("@/app/api/tools/route");
});

afterAll(() => {
  mcpLib.closeAllMcpConnections();
  if (prevDb === undefined) delete process.env.CHAT_DB_PATH;
  else process.env.CHAT_DB_PATH = prevDb;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("local MCP plugins", () => {
  it("parses args/env and creates/updates/deletes plugins through the API", async () => {
    expect(pluginLib.parsePluginArgs('"a b" c')).toEqual(["a b", "c"]);
    expect(pluginLib.parsePluginArgs('["x","y"]')).toEqual(["x", "y"]);
    expect(pluginLib.parsePluginEnv("A=1\nB='two'")).toEqual({ A: "1", B: "two" });

    const createRes = await pluginsRoute.POST(
      new Request("http://localhost:3000/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Kibon Test MCP",
          command: process.execPath,
          args: [fakeScript],
          env: "MCP_TEST_VALUE=hello-plugin",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { plugin: { id: string; slug: string; enabled: boolean } };
    expect(created.plugin.enabled).toBe(true);
    expect(created.plugin.slug).toBe("kibon_test_mcp");

    const listRes = await pluginsRoute.GET(new Request("http://localhost:3000/api/plugins"));
    const listed = (await listRes.json()) as {
      plugins: {
        id: string;
        enabled: boolean;
        toolCount: number;
        error: string | null;
        tools: { name: string }[];
        envKeys: string[];
      }[];
    };
    const plugin = listed.plugins.find((p) => p.id === created.plugin.id)!;
    expect(plugin.enabled).toBe(true);
    expect(plugin.error).toBeNull();
    expect(plugin.toolCount).toBe(4);
    expect(plugin.tools.map((t) => t.name)).toContain("echo");
    expect(plugin.envKeys).toEqual(["MCP_TEST_VALUE"]);

    const patchRes = await pluginIdRoute.PATCH(
      new Request("http://localhost:3000/api/plugins/" + created.plugin.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      }),
      { params: Promise.resolve({ id: created.plugin.id }) },
    );
    expect(patchRes.status).toBe(200);
    const afterDisable = await pluginsRoute.GET(new Request("http://localhost:3000/api/plugins"));
    const disabled = ((await afterDisable.json()) as { plugins: { id: string; enabled: boolean; toolCount: number }[] }).plugins.find(
      (p) => p.id === created.plugin.id,
    )!;
    expect(disabled.enabled).toBe(false);
    expect(disabled.toolCount).toBe(0);

    const delRes = await pluginIdRoute.DELETE(
      new Request("http://localhost:3000/api/plugins/" + created.plugin.id, { method: "DELETE" }),
      { params: Promise.resolve({ id: created.plugin.id }) },
    );
    expect(delRes.status).toBe(200);
    const empty = (await (await pluginsRoute.GET(new Request("http://localhost:3000/api/plugins"))).json()) as {
      plugins: unknown[];
    };
    expect(empty.plugins).toHaveLength(0);
  });

  it("exposes enabled MCP tools through the app tools bridge and executes calls", async () => {
    const plugin = pluginLib.createPlugin({
      name: "Kibon Test MCP",
      command: process.execPath,
      args: [fakeScript],
      env: { MCP_TEST_VALUE: "hello-plugin" },
    });

    const getRes = await toolsRoute.GET();
    const tools = ((await getRes.json()) as { tools: { name: string; description: string; inputSchema: unknown }[] }).tools;
    const exposed = tools.find((t) => t.name === "kibon_test_mcp__echo");
    expect(exposed).toBeTruthy();
    expect(exposed?.description).toContain("Kibon Test MCP");
    expect(exposed?.inputSchema).toBeTruthy();
    expect(tools.some((t) => t.name === "calculate")).toBe(true);

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await toolsRoute.POST(
        new Request("http://localhost:3000/api/tools", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, args }),
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { result: string; args: string };
    };
    expect((await call("kibon_test_mcp__echo", { message: "안녕 MCP" })).result).toBe("안녕 MCP");
    expect((await call("kibon_test_mcp__add", { a: 2, b: 3 })).result).toBe("5");
    expect((await call("kibon_test_mcp__env", {})).result).toBe("hello-plugin");
    expect((await call("kibon_test_mcp__fail", {})).result).toBe("오류: boom");
    expect((await call("calculate", { expression: "7*6" })).result).toBe("42");

    pluginLib.deletePlugin(plugin.id);
    mcpLib.closeAllMcpConnections();
  });

  it("reports a friendly error for an unreachable command", async () => {
    const plugin = pluginLib.createPlugin({
      name: "Broken MCP",
      command: "/nonexistent/kibon-mcp-server",
      args: [],
    });
    const list = await pluginLib.listPluginsWithStatus();
    const broken = list.find((p) => p.id === plugin.id)!;
    expect(broken.error).toContain("명령을 찾을 수 없습니다");
    pluginLib.deletePlugin(plugin.id);
  });
});
