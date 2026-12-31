import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildCodexInputItems,
  codexComplete,
  friendlyCodexError,
  getCodexStatus,
  listCodexModels,
  runCodexStreaming,
} from "@/lib/codex";
import { isCodexSubscriptionModel, modelDisplayName } from "@/lib/types";

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let tmpDir = "";
let uploadsDir = "";
let fakeCli = "";
let argsCapture = "";
let messagesCapture = "";
let prevCli: string | undefined;
let prevHome: string | undefined;

const fakeScript = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "login" && args[1] === "status") {
  process.stderr.write("Logged in using ChatGPT" + String.fromCharCode(10));
  process.exit(0);
}
if (args[0] === "app-server") {
  if (process.env.FAKE_CODEX_ARGS) fs.writeFileSync(process.env.FAKE_CODEX_ARGS, JSON.stringify(args));
  let buf = "";
  const NL = String.fromCharCode(10);
  const send = (o) => process.stdout.write(JSON.stringify(o) + NL);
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
      if (process.env.FAKE_CODEX_MESSAGES) fs.appendFileSync(process.env.FAKE_CODEX_MESSAGES, line + NL);
      if (msg.method === "initialize") {
        send({ jsonrpc: "2.0", id: msg.id, result: { userAgent: "fake", codexHome: "/tmp", platformFamily: "unix", platformOs: "macos" } });
      } else if (msg.method === "thread/start") {
        send({ jsonrpc: "2.0", id: msg.id, result: { thread: { id: "th_test" }, model: msg.params?.model || "gpt-6-luna", modelProvider: "openai" } });
      } else if (msg.method === "turn/start") {
        send({ jsonrpc: "2.0", id: msg.id, result: { turn: { id: "tu_test", items: [], status: "inProgress" } } });
        const inputText = Array.isArray(msg.params?.input) ? msg.params.input.map((x) => x.text || "").join(NL) : "";
        setImmediate(() => {
          send({ jsonrpc: "2.0", method: "item/reasoning/summaryTextDelta", params: { threadId: "th_test", turnId: "tu_test", itemId: "rs_1", summaryIndex: 0, delta: "생각" } });
          send({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId: "th_test", turnId: "tu_test", itemId: "msg_1", delta: "코덱스 " } });
          send({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId: "th_test", turnId: "tu_test", itemId: "msg_1", delta: "답변" } });
          if (inputText.includes("TOOL_TEST")) {
            send({ jsonrpc: "2.0", method: "item/completed", params: { threadId: "th_test", turnId: "tu_test", item: { type: "mcpToolCall", id: "mcp_1", server: "kibon", tool: "calculate", arguments: { expression: "1+1" }, status: "completed", result: { content: [{ type: "text", text: "2" }] }, error: null } } });
          }
          send({ jsonrpc: "2.0", method: "item/completed", params: { threadId: "th_test", turnId: "tu_test", item: { type: "reasoning", id: "rs_1", summary: ["생각"], content: [] } } });
          send({ jsonrpc: "2.0", method: "item/completed", params: { threadId: "th_test", turnId: "tu_test", item: { type: "agentMessage", id: "msg_1", text: "코덱스 답변", phase: "final_answer" } } });
          send({ jsonrpc: "2.0", method: "thread/tokenUsage/updated", params: { threadId: "th_test", turnId: "tu_test", tokenUsage: { total: { inputTokens: 120, cachedInputTokens: 40, outputTokens: 5, totalTokens: 125 }, last: { inputTokens: 120, cachedInputTokens: 40, outputTokens: 5, totalTokens: 125 } } } });
          send({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: "th_test", turn: { id: "tu_test", status: "completed", error: null, items: [{ type: "agentMessage", id: "msg_1", text: "코덱스 답변", phase: "final_answer" }] } } });
        });
      } else if (msg.id !== undefined) {
        send({ jsonrpc: "2.0", id: msg.id, result: {} });
      }
    }
  });
  process.stdin.on("end", () => setTimeout(() => process.exit(0), 30));
  setTimeout(() => process.exit(0), 8000);
}
`;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-codex-"));
  uploadsDir = path.join(tmpDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, "pic.png"), tinyPng);
  const home = path.join(tmpDir, "codex-home");
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(
    path.join(home, "config.toml"),
    '[mcp_servers.hermes]\ncommand = "/bin/false"\n\n[mcp_servers.hermes.env]\nFOO = "bar"\n',
  );
  fs.writeFileSync(
    path.join(home, "models_cache.json"),
    JSON.stringify({
      models: [
        { slug: "gpt-reserve", display_name: "GPT-Reserve", visibility: "hide", priority: 1 },
        { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list", priority: 2 },
        { slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", visibility: "list", priority: 3 },
        { slug: "codex-auto-review", display_name: "Codex Auto Review", visibility: "hide", priority: 4 },
      ],
    }),
  );
  fakeCli = path.join(tmpDir, "fake-codex.cjs");
  fs.writeFileSync(fakeCli, fakeScript, { mode: 0o755 });
  argsCapture = path.join(tmpDir, "args.json");
  messagesCapture = path.join(tmpDir, "messages.jsonl");
  prevCli = process.env.CODEX_CLI_PATH;
  prevHome = process.env.CODEX_HOME;
  process.env.CODEX_CLI_PATH = fakeCli;
  process.env.CODEX_HOME = home;
  process.env.FAKE_CODEX_ARGS = argsCapture;
  process.env.FAKE_CODEX_MESSAGES = messagesCapture;
});

afterAll(() => {
  if (prevCli === undefined) delete process.env.CODEX_CLI_PATH;
  else process.env.CODEX_CLI_PATH = prevCli;
  if (prevHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = prevHome;
  delete process.env.FAKE_CODEX_ARGS;
  delete process.env.FAKE_CODEX_MESSAGES;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function streamOptions(overrides: Partial<Parameters<typeof runCodexStreaming>[0]> = {}) {
  return {
    model: "codex-gpt-6-luna",
    systemPrompt: "테스트 시스템",
    messages: [{ role: "user" as const, content: "안녕" }],
    uploadsDir,
    appUrl: "http://localhost:3000",
    toolsEnabled: true,
    imageBackend: "filter" as const,
    imageEndpoint: "",
    imageModel: "",
    signal: new AbortController().signal,
    onDelta: () => {},
    onReasoning: () => {},
    onTool: () => {},
    ...overrides,
  };
}

describe("codex subscription helpers", () => {
  it("maps display names and detects codex model ids", () => {
    expect(isCodexSubscriptionModel("codex-gpt-6-luna")).toBe(true);
    expect(isCodexSubscriptionModel("claude-sonnet")).toBe(false);
    expect(modelDisplayName("codex-gpt-6-luna")).toBe("Codex GPT-6-Luna");
    expect(modelDisplayName("codex-gpt-5.6-luna")).toBe("Codex GPT-5.6-Luna");
  });

  it("detects the local Codex CLI login and lists visible ChatGPT models from the cache", async () => {
    const status = await getCodexStatus();
    expect(status.installed).toBe(true);
    expect(status.loggedIn).toBe(true);
    expect(status.authMethod).toBe("chatgpt");
    const models = await listCodexModels();
    expect(models.map((m) => m.id)).toEqual(["codex-gpt-6-luna", "codex-gpt-5.6-luna"]);
    expect(models[0].label).toBe("Codex GPT-6-Luna");
    expect(models.every((m) => m.provider === "codex")).toBe(true);
    expect(models[0].capabilities).toEqual(["tools", "vision"]);
  });

  it("builds text transcript and local image items from history", () => {
    const items = buildCodexInputItems(
      [
        { role: "user", content: "이 사진 설명해줘\n\n![사진](/api/uploads/pic.png)" },
        { role: "assistant", content: "설명입니다." },
        { role: "user", content: "더 자세히" },
      ],
      uploadsDir,
    );
    const text = items.find((i) => i.type === "text") as { text: string };
    const image = items.find((i) => i.type === "localImage") as { path: string };
    expect(text.text).toContain("사용자:");
    expect(text.text).toContain("어시스턴트:");
    expect(text.text).toContain("더 자세히");
    expect(text.text).not.toContain("/api/uploads/pic.png");
    expect(image.path).toBe(path.join(uploadsDir, "pic.png"));
  });

  it("streams text, reasoning, tool traces and usage through app-server", async () => {
    const deltas: string[] = [];
    const reasonings: string[] = [];
    const tools: { name: string; result: string }[] = [];
    const result = await runCodexStreaming(
      streamOptions({
        messages: [
          {
            role: "user",
            content: "TOOL_TEST 안녕\n\n![사진](/api/uploads/pic.png)",
          },
        ],
        onDelta: (d) => deltas.push(d),
        onReasoning: (d) => reasonings.push(d),
        onTool: (t) => tools.push({ name: t.name, result: t.result }),
      }),
    );

    expect(result.error).toBeNull();
    expect(result.content).toBe("코덱스 답변");
    expect(deltas.join("")).toBe("코덱스 답변");
    expect(result.reasoning).toContain("생각");
    expect(reasonings.join("")).toContain("생각");
    expect(result.promptTokens).toBe(120);
    expect(result.completionTokens).toBe(5);
    expect(tools).toEqual([{ name: "calculate", result: "2" }]);
    expect(result.tools[0].args).toContain("1+1");

    const args = JSON.parse(fs.readFileSync(argsCapture, "utf8")) as string[];
    expect(args).toContain("app-server");
    expect(args).toContain('openai_base_url="https://chatgpt.com/backend-api/codex"');
    expect(args).toContain("mcp_servers.hermes.enabled=false");
    expect(args).toContain('mcp_servers.kibon.default_tools_approval_mode="approve"');
    expect(args.some((a) => a.startsWith("mcp_servers.kibon.command="))).toBe(true);

    const messages = fs
      .readFileSync(messagesCapture, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { method?: string; params?: Record<string, unknown> });
    const threadStart = messages.find((m) => m.method === "thread/start");
    expect(threadStart?.params?.model).toBe("gpt-6-luna");
    expect(threadStart?.params?.baseInstructions).toBe("테스트 시스템");
    const turnStart = messages.find((m) => m.method === "turn/start");
    const input = turnStart?.params?.input as { type: string; text?: string; path?: string }[];
    expect(input.some((i) => i.type === "localImage" && i.path === path.join(uploadsDir, "pic.png"))).toBe(true);
    expect(input.find((i) => i.type === "text")?.text).toContain("TOOL_TEST 안녕");
  });

  it("omits the kibon MCP config when tools are disabled", async () => {
    const result = await runCodexStreaming(streamOptions({ toolsEnabled: false }));
    expect(result.error).toBeNull();
    const args = JSON.parse(fs.readFileSync(argsCapture, "utf8")) as string[];
    expect(args.some((a) => a.includes("mcp_servers.kibon"))).toBe(false);
  });

  it("returns a single-turn title completion", async () => {
    const title = await codexComplete({ model: "codex-gpt-6-luna", system: "제목", prompt: "대화" });
    expect(title).toBe("코덱스 답변");
  });

  it("maps common Codex errors to friendly Korean messages", () => {
    expect(friendlyCodexError("Not logged in")).toContain("로그인");
    expect(friendlyCodexError("rate limit reached")).toContain("한도");
    expect(friendlyCodexError("529 overloaded")).toContain("혼잡");
    expect(friendlyCodexError("model is not supported when using Codex with a ChatGPT account")).toContain(
      "ChatGPT 계정",
    );
    expect(friendlyCodexError("일반 오류")).toBe("일반 오류");
  });
});
