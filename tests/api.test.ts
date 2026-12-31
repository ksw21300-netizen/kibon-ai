/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

const ROOT = process.cwd();
const UPLOADS = path.join(ROOT, "data", "uploads");
const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type Recorded = {
  url: string;
  method: string;
  body: any;
  headers: http.IncomingHttpHeaders;
};
type Handler = (body: any, rec: Recorded, res: http.ServerResponse) => void | Promise<void>;

let tmpDir = "";
let dbPath = "";
let server: http.Server;
let port = 0;
let requests: Recorded[] = [];
let chatHandler: Handler = (_body, _rec, res) => {
  res.writeHead(500);
  res.end("no handler");
};

let chatRoute: typeof import("@/app/api/chat/route");
let sessionsRoute: typeof import("@/app/api/sessions/route");
let sessionRoute: typeof import("@/app/api/sessions/[id]/route");
let titleRoute: typeof import("@/app/api/sessions/[id]/title/route");
let modelsRoute: typeof import("@/app/api/models/route");
let hermesStatusRoute: typeof import("@/app/api/hermes/status/route");

let seq = 0;
function chunk(
  model: string,
  delta: Record<string, unknown>,
  finish: string | null = null,
  usage?: { prompt_tokens: number; completion_tokens: number },
) {
  const obj: Record<string, unknown> = {
    id: `chatcmpl-${++seq}`,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
  if (usage) obj.usage = { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens };
  return obj;
}

function sse(res: http.ServerResponse, frames: Record<string, unknown>[]) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" });
  for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

async function readEvents(res: Response): Promise<any[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const events: any[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = raw.split("\n").find((l) => l.startsWith("data: "));
      if (line) events.push(JSON.parse(line.slice(6)));
    }
  }
  return events;
}

async function postChat(body: Record<string, unknown>) {
  const res = await chatRoute.POST(
    new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: "test",
        model: "test-model",
        temperature: 0.2,
        maxTokens: 256,
        toolsEnabled: true,
        ...body,
      }),
    }),
  );
  expect(res.status).toBe(200);
  const events = await readEvents(res);
  return {
    events,
    done: events.filter((e) => e.type === "done"),
    errors: events.filter((e) => e.type === "error"),
    tools: events.filter((e) => e.type === "tool"),
    notices: events.filter((e) => e.type === "notice"),
    deltas: events.filter((e) => e.type === "delta"),
  };
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-api-"));
  dbPath = path.join(tmpDir, "chat.db");
  process.env.CHAT_DB_PATH = dbPath;

  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: any = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    const rec: Recorded = { url: req.url ?? "", method: req.method ?? "", body, headers: req.headers };
    requests.push(rec);
    try {
      await chatHandler(body, rec, res);
    } catch (error) {
      res.writeHead(500);
      res.end(String(error));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;

  chatRoute = await import("@/app/api/chat/route");
  sessionsRoute = await import("@/app/api/sessions/route");
  sessionRoute = await import("@/app/api/sessions/[id]/route");
  titleRoute = await import("@/app/api/sessions/[id]/title/route");
  modelsRoute = await import("@/app/api/models/route");
  hermesStatusRoute = await import("@/app/api/hermes/status/route");
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  requests = [];
});

describe("POST /api/chat", () => {
  it("runs tools, accumulates usage, streams reasoning and persists meta.reasoning", async () => {
    chatHandler = (body, _rec, res) => {
      const hasToolResult = body.messages.some((m: any) => m.role === "tool");
      if (!hasToolResult) {
        sse(res, [
          chunk(body.model, { reasoning_content: "먼저 현재 시각을 확인합니다." }),
          chunk(body.model, {
            tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "get_current_time", arguments: "{}" } }],
          }),
          chunk(body.model, {}, "tool_calls", { prompt_tokens: 10, completion_tokens: 5 }),
        ]);
      } else {
        sse(res, [
          chunk(body.model, { content: "지금 시각을 확인했어요." }),
          chunk(body.model, {}, "stop", { prompt_tokens: 15, completion_tokens: 7 }),
        ]);
      }
    };

    const result = await postChat({
      model: "tool-model",
      messages: [{ role: "user", content: "지금 몇 시야?" }],
    });

    expect(requests.length).toBe(2);
    expect(requests[0].url).toBe("/v1/chat/completions");
    const second = requests[1].body.messages;
    expect(second.some((m: any) => m.role === "tool" && m.tool_call_id === "call_1")).toBe(true);

    expect(result.tools.length).toBe(1);
    expect(result.tools[0].tool.name).toBe("get_current_time");
    expect(result.errors.length).toBe(0);
    const done = result.done[0];
    expect(done.content).toBe("지금 시각을 확인했어요.");
    expect(done.meta.tools[0].name).toBe("get_current_time");
    expect(done.meta.usage.promptTokens).toBe(25);
    expect(done.meta.usage.completionTokens).toBe(12);
    expect(done.meta.reasoning).toContain("먼저 현재 시각을 확인합니다.");

    const db = new Database(dbPath, { readonly: true });
    const row = db
      .prepare("select role, meta from messages where session_id = ? order by id")
      .all(done.sessionId) as { role: string; meta: string | null }[];
    db.close();
    expect(row.map((r) => r.role)).toEqual(["user", "assistant"]);
    const savedMeta = JSON.parse(row[1].meta ?? "{}");
    expect(savedMeta.reasoning).toContain("먼저 현재 시각을 확인합니다.");
    expect(savedMeta.usage.promptTokens).toBe(25);
  });

  it("applies vision capability per model in compare mode", async () => {
    const visionFile = path.join(UPLOADS, "__test-vision.png");
    fs.mkdirSync(UPLOADS, { recursive: true });
    fs.writeFileSync(visionFile, tinyPng);
    try {
      chatHandler = (body, _rec, res) => {
        sse(res, [
          chunk(body.model, { content: `${body.model} ok` }),
          chunk(body.model, {}, "stop", { prompt_tokens: 5, completion_tokens: 1 }),
        ]);
      };
      const result = await postChat({
        model: "vision-model",
        compareModel: "blind-model",
        visionModels: ["vision-model"],
        toolsEnabled: false,
        messages: [
          {
            role: "user",
            content: "이 사진 설명해줘\n\n![pic](/api/uploads/__test-vision.png)",
          },
        ],
      });

      expect(result.done.length).toBe(2);
      expect(result.notices.map((n) => n.message).join(" ")).toContain("blind-model");
      const visionReq = requests.find((r) => r.body.model === "vision-model")!;
      const blindReq = requests.find((r) => r.body.model === "blind-model")!;
      const lastVision = visionReq.body.messages[visionReq.body.messages.length - 1];
      const lastBlind = blindReq.body.messages[blindReq.body.messages.length - 1];
      expect(Array.isArray(lastVision.content)).toBe(true);
      expect(JSON.stringify(lastVision.content)).toContain("image_url");
      expect(typeof lastBlind.content).toBe("string");
      expect(lastBlind.content).toContain("이미지 첨부");
    } finally {
      fs.rmSync(visionFile, { force: true });
    }
  });

  it("bridges images through a vision helper for text-only models (and caches descriptions)", async () => {
    const bridgeFile = path.join(UPLOADS, "__test-bridge.png");
    fs.mkdirSync(UPLOADS, { recursive: true });
    fs.writeFileSync(bridgeFile, tinyPng);
    const prevHandler = chatHandler;
    try {
      let helperCalls = 0;
      chatHandler = (body, rec, res) => {
        if (rec.url === "/api/chat") {
          helperCalls++;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              message: {
                role: "assistant",
                content: "빨간 원, 파란 사각형, 초록 삼각형과 'KIBON 42' 글자가 보입니다.",
              },
              done: true,
            }),
          );
          return;
        }
        sse(res, [
          chunk(body.model, { content: "사진 설명을 바탕으로 답합니다." }),
          chunk(body.model, {}, "stop", { prompt_tokens: 10, completion_tokens: 4 }),
        ]);
      };

      const body = {
        model: "qwen4-hermes",
        ollama: true,
        visionModels: [],
        visionHelperModel: "qwen3-vl:8b",
        toolsEnabled: false,
        messages: [
          { role: "user", content: "이 이미지 설명해줘\n\n![pic](/api/uploads/__test-bridge.png)" },
        ],
      };
      const result = await postChat(body);

      expect(requests.length).toBe(2);
      const helperReq = requests.find((r) => r.url === "/api/chat")!;
      expect(helperReq.body.model).toBe("qwen3-vl:8b");
      expect(helperReq.body.stream).toBe(false);
      expect(helperReq.body.think).toBe(false);
      expect(helperReq.body.messages[0].images[0]).toBe(tinyPng.toString("base64"));

      const upstream = requests.find((r) => r.url === "/v1/chat/completions")!;
      const last = upstream.body.messages[upstream.body.messages.length - 1];
      expect(typeof last.content).toBe("string");
      expect(last.content).toContain("KIBON 42");
      expect(last.content).toContain("대신 읽은 내용");
      expect(JSON.stringify(upstream.body.messages)).not.toContain("image_url");
      const notices = result.notices.map((n) => n.message).join(" ");
      expect(notices).toContain("qwen3-vl:8b");
      expect(notices).toContain("사진을 읽은 설명");
      expect(result.done[0].content).toContain("사진 설명");
      expect(helperCalls).toBe(1);

      // Same image in the next request reuses the cached description.
      requests = [];
      const second = await postChat(body);
      expect(second.done[0].content).toContain("사진 설명");
      expect(requests.filter((r) => r.url === "/api/chat").length).toBe(0);
      expect(helperCalls).toBe(1);
    } finally {
      chatHandler = prevHandler;
      fs.rmSync(bridgeFile, { force: true });
    }
  });

  it("falls back to the image filename when the vision helper fails", async () => {
    const bridgeFile = path.join(UPLOADS, "__test-bridge-fail.png");
    fs.mkdirSync(UPLOADS, { recursive: true });
    fs.writeFileSync(bridgeFile, tinyPng);
    try {
      chatHandler = (body, rec, res) => {
        if (rec.url === "/api/chat") {
          res.writeHead(500);
          res.end("helper down");
          return;
        }
        sse(res, [
          chunk(body.model, { content: "파일 이름만 보고 답합니다." }),
          chunk(body.model, {}, "stop", { prompt_tokens: 6, completion_tokens: 2 }),
        ]);
      };
      const result = await postChat({
        model: "qwen4-hermes",
        ollama: true,
        visionModels: [],
        visionHelperModel: "qwen3-vl:8b",
        toolsEnabled: false,
        messages: [
          { role: "user", content: "이미지는?\n\n![pic](/api/uploads/__test-bridge-fail.png)" },
        ],
      });
      const upstream = requests.find((r) => r.url === "/v1/chat/completions")!;
      const last = upstream.body.messages[upstream.body.messages.length - 1];
      expect(last.content).toContain("이미지 첨부");
      expect(result.notices.map((n) => n.message).join(" ")).toContain("파일 이름만");
      expect(result.done[0].content).toContain("파일 이름만 보고");
    } finally {
      fs.rmSync(bridgeFile, { force: true });
    }
  });

  it("skips duplicate tool calls and nudges the model to finish", async () => {
    chatHandler = (body, _rec, res) => {
      const hasNudge = body.messages.some(
        (m: any) => m.role === "system" && String(m.content).includes("같은 도구를 반복하지"),
      );
      if (hasNudge) {
        sse(res, [
          chunk(body.model, { content: "완료" }),
          chunk(body.model, {}, "stop", { prompt_tokens: 4, completion_tokens: 1 }),
        ]);
        return;
      }
      sse(res, [
        chunk(body.model, {
          tool_calls: [
            { index: 0, id: `dup_${requests.length}`, type: "function", function: { name: "list_directory", arguments: '{"path":"."}' } },
          ],
        }),
        chunk(body.model, {}, "tool_calls", { prompt_tokens: 3, completion_tokens: 2 }),
      ]);
    };

    const result = await postChat({
      messages: [{ role: "user", content: "폴더에 뭐 있어?" }],
    });

    expect(requests.length).toBe(3);
    expect(requests[1].body.tools).toBeDefined();
    expect(requests[2].body.tools).toBeUndefined();
    const lastMessages = requests[2].body.messages;
    expect(
      lastMessages.some((m: any) => m.role === "tool" && String(m.content).includes("이미 실행했습니다")),
    ).toBe(true);
    expect(result.tools.length).toBe(1);
    expect(result.done[0].content).toBe("완료");
    expect(result.done[0].meta.tools.length).toBe(1);
  });

  it("disables tools and adds a nudge on the last tool step", async () => {
    const expressions = ["1+1", "2+2", "3+3", "4+4"];
    let n = 0;
    chatHandler = (body, _rec, res) => {
      const index = n++;
      if (index < expressions.length) {
        sse(res, [
          chunk(body.model, {
            tool_calls: [
              {
                index: 0,
                id: `calc_${index}`,
                type: "function",
                function: { name: "calculate", arguments: JSON.stringify({ expression: expressions[index] }) },
              },
            ],
          }),
          chunk(body.model, {}, "tool_calls", { prompt_tokens: 2, completion_tokens: 2 }),
        ]);
      } else {
        sse(res, [
          chunk(body.model, { content: "끝" }),
          chunk(body.model, {}, "stop", { prompt_tokens: 2, completion_tokens: 1 }),
        ]);
      }
    };

    const result = await postChat({ messages: [{ role: "user", content: "계산해줘" }] });
    expect(requests.length).toBe(5);
    expect(requests[4].body.tools).toBeUndefined();
    expect(
      requests[4].body.messages.some(
        (m: any) => m.role === "system" && String(m.content).includes("도구 호출 한도"),
      ),
    ).toBe(true);
    expect(result.tools.length).toBe(4);
    expect(result.done[0].content).toBe("끝");
  });

  it("auto-retries empty reasoning answers via native /api/chat with think:false", async () => {
    chatHandler = (body, rec, res) => {
      if (rec.url === "/api/chat") {
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        for (const frame of [
          { model: body.model, message: { role: "assistant", content: "정답" }, done: false },
          { model: body.model, message: { role: "assistant", content: "입니다" }, done: false },
          {
            model: body.model,
            message: { role: "assistant", content: "" },
            done: true,
            done_reason: "stop",
            prompt_eval_count: 11,
            eval_count: 4,
          },
        ]) {
          res.write(`${JSON.stringify(frame)}\n`);
        }
        res.end();
        return;
      }
      sse(res, [
        chunk(body.model, { reasoning_content: "생각만 하다가 끝났습니다." }),
        chunk(body.model, {}, "length", { prompt_tokens: 10, completion_tokens: 8 }),
      ]);
    };

    const result = await postChat({
      ollama: true,
      model: "thinking-model",
      maxTokens: 64,
      toolsEnabled: false,
      messages: [{ role: "user", content: "2+2?" }],
    });

    expect(requests.length).toBe(2);
    const native = requests[1];
    expect(native.url).toBe("/api/chat");
    expect(native.body.think).toBe(false);
    expect(native.body.stream).toBe(true);
    expect(native.body.options.num_predict).toBe(64);
    expect(native.body.messages[0].role).toBe("system");

    expect(result.deltas.map((e) => e.delta).join("")).toBe("정답입니다");
    expect(result.errors.length).toBe(0);
    const done = result.done[0];
    expect(done.content).toBe("정답입니다");
    expect(done.meta.usage.promptTokens).toBe(21);
    expect(done.meta.usage.completionTokens).toBe(12);
    expect(done.meta.reasoning).toContain("생각만");
  });

  it("explains empty answers when retry is unavailable (non-Ollama)", async () => {
    chatHandler = (body, _rec, res) => {
      sse(res, [
        chunk(body.model, { reasoning_content: "생각만..." }),
        chunk(body.model, {}, "length", { prompt_tokens: 5, completion_tokens: 8 }),
      ]);
    };
    const result = await postChat({
      ollama: false,
      model: "cloud-thinking",
      maxTokens: 64,
      toolsEnabled: false,
      messages: [{ role: "user", content: "hi" }],
    });
    expect(requests.length).toBe(1);
    expect(result.done[0].content).toBe("");
    expect(result.errors[0].error).toContain("최대 답변 토큰");
  });

  it("maps invalid tool call argument errors to a friendly message", async () => {
    chatHandler = (_body, _rec, res) => {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: { message: "invalid tool call arguments: expected JSON", type: "invalid_request_error" },
        }),
      );
    };
    const result = await postChat({ messages: [{ role: "user", content: "hi" }] });
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].error).toContain("도구 호출 형식");
  });

  it("streams ChatGPT Codex models through the local Codex CLI", async () => {
    const fake = path.join(tmpDir, "fake-codex.cjs");
    const capture = path.join(tmpDir, "codex-calls.jsonl");
    const home = path.join(tmpDir, "codex-home");
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(
      fake,
      `#!/usr/bin/env node
const fs = require("node:fs");
const NL = String.fromCharCode(10);
if (process.argv[2] === "login") {
  process.stderr.write("Logged in using ChatGPT" + NL);
  process.exit(0);
}
let buf = "";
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
    if (process.env.FAKE_CODEX_CAPTURE) fs.appendFileSync(process.env.FAKE_CODEX_CAPTURE, line + NL);
    if (msg.method === "initialize") {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    } else if (msg.method === "thread/start") {
      send({ jsonrpc: "2.0", id: msg.id, result: { thread: { id: "th_1" } } });
    } else if (msg.method === "turn/start") {
      send({ jsonrpc: "2.0", id: msg.id, result: { turn: { id: "tu_1" } } });
      const inputText = Array.isArray(msg.params && msg.params.input) ? msg.params.input.map((x) => x.text || "").join(NL) : "";
      setImmediate(() => {
        send({ jsonrpc: "2.0", method: "item/reasoning/summaryTextDelta", params: { threadId: "th_1", turnId: "tu_1", itemId: "rs_1", summaryIndex: 0, delta: "생각 중" } });
        if (inputText.includes("TOOL_TEST")) {
          send({ jsonrpc: "2.0", method: "item/completed", params: { threadId: "th_1", turnId: "tu_1", item: { type: "mcpToolCall", id: "mcp_1", server: "kibon", tool: "calculate", arguments: { expression: "1+1" }, status: "completed", result: { content: [{ type: "text", text: "2" }] }, error: null } } });
        }
        send({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId: "th_1", turnId: "tu_1", itemId: "msg_1", delta: "코덱스 " } });
        send({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId: "th_1", turnId: "tu_1", itemId: "msg_1", delta: "답변" } });
        send({ jsonrpc: "2.0", method: "thread/tokenUsage/updated", params: { threadId: "th_1", turnId: "tu_1", tokenUsage: { total: { inputTokens: 120, cachedInputTokens: 40, outputTokens: 5 } } } });
        send({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: "th_1", turn: { id: "tu_1", status: "completed", error: null, items: [{ type: "agentMessage", id: "msg_1", text: "코덱스 답변" }] } } });
      });
    } else if (msg.id !== undefined) {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  }
});
process.stdin.on("end", () => setTimeout(() => process.exit(0), 30));
setTimeout(() => process.exit(0), 8000);
`,
      { mode: 0o755 },
    );
    const prevCli = process.env.CODEX_CLI_PATH;
    const prevHome = process.env.CODEX_HOME;
    const prevCapture = process.env.FAKE_CODEX_CAPTURE;
    process.env.CODEX_CLI_PATH = fake;
    process.env.CODEX_HOME = home;
    process.env.FAKE_CODEX_CAPTURE = capture;
    try {
      const result = await postChat({
        model: "codex-gpt-6-luna",
        baseUrl: `http://127.0.0.1:${port}/v1`,
        toolsEnabled: true,
        toolsModels: ["codex-gpt-6-luna"],
        visionModels: ["codex-gpt-6-luna"],
        messages: [{ role: "user", content: "TOOL_TEST 안녕" }],
      });

      expect(requests.length).toBe(0);
      expect(result.errors.length).toBe(0);
      expect(result.deltas.map((e) => e.delta).join("")).toBe("코덱스 답변");
      const done = result.done[0];
      expect(done.content).toBe("코덱스 답변");
      expect(done.meta.usage.promptTokens).toBe(120);
      expect(done.meta.usage.completionTokens).toBe(5);
      expect(done.meta.reasoning).toContain("생각 중");
      expect(result.tools.length).toBe(1);
      expect(result.tools[0].tool.name).toBe("calculate");
      expect(result.tools[0].tool.result).toBe("2");
      expect(done.meta.tools[0].name).toBe("calculate");
      const calls = fs.readFileSync(capture, "utf8");
      expect(calls).toContain('"method":"thread/start"');
      expect(calls).toContain("TOOL_TEST 안녕");
    } finally {
      if (prevCli === undefined) delete process.env.CODEX_CLI_PATH;
      else process.env.CODEX_CLI_PATH = prevCli;
      if (prevHome === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = prevHome;
      if (prevCapture === undefined) delete process.env.FAKE_CODEX_CAPTURE;
      else process.env.FAKE_CODEX_CAPTURE = prevCapture;
      fs.rmSync(fake, { force: true });
      fs.rmSync(capture, { force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("streams Hermes Agent models, persists and resumes the Hermes session, and resets on edit", async () => {
    const hermesHome = path.join(tmpDir, "hermes-home");
    const profileDir = path.join(hermesHome, "profiles", "javis");
    fs.mkdirSync(profileDir, { recursive: true });
    fs.writeFileSync(path.join(hermesHome, "active_profile"), "javis\n");
    fs.writeFileSync(
      path.join(profileDir, "config.yaml"),
      "model:\n  default: gpt-6.2-sol\n  provider: openai-codex\n  base_url: https://chatgpt.com/backend-api/codex\n",
    );

    const fake = path.join(tmpDir, "fake-hermes.cjs");
    const capture = path.join(tmpDir, "hermes-calls.jsonl");
    fs.writeFileSync(
      fake,
      `#!/usr/bin/env node
const fs = require("node:fs");
const NL = String.fromCharCode(10);
const args = process.argv.slice(2);
if (process.env.FAKE_HERMES_CAPTURE) fs.appendFileSync(process.env.FAKE_HERMES_CAPTURE, JSON.stringify(args) + NL);
const send = (o) => process.stdout.write(JSON.stringify(o) + NL);
const prompt = args[args.indexOf("-q") + 1] || "";
const resumeIdx = args.indexOf("--resume");
const resumeId = resumeIdx >= 0 ? args[resumeIdx + 1] : "";
process.stderr.write("  Bitwarden Secrets Manager: applied 4 secrets" + NL);
send({ type: "system", subtype: "init", model: "", session_id: "" });
if (prompt.includes("TOOL_TEST")) {
  send({ type: "tool_use", name: "terminal", tool_call_id: "call_1", input: { command: "echo ok" } });
  send({ type: "tool_result", name: "terminal", tool_call_id: "call_1", output: JSON.stringify({ output: "ok", exit_code: 0, error: null }), is_error: false });
}
if (prompt.includes("수정된 질문")) {
  send({ type: "text", text: "수정 " });
  send({ type: "text", text: "답변" });
  send({ type: "result", session_id: "hermes-local-2", exit_code: 0, text: "수정 답변", tokens: { input: 33, output: 2, total: 35 } });
} else if (resumeIdx >= 0) {
  send({ type: "text", text: "이어서 " });
  send({ type: "text", text: "답변" });
  send({ type: "result", session_id: resumeId, exit_code: 0, text: "이어서 답변", tokens: { input: 41, output: 3, total: 44 } });
} else {
  send({ type: "text", text: "헤르메스 " });
  send({ type: "text", text: "답변" });
  send({ type: "result", session_id: "hermes-local-1", exit_code: 0, text: "헤르메스 답변", tokens: { input: 30, output: 4, total: 34 } });
}
`,
      { mode: 0o755 },
    );

    const prevCli = process.env.HERMES_CLI_PATH;
    const prevHome = process.env.HERMES_HOME;
    const prevCapture = process.env.FAKE_HERMES_CAPTURE;
    process.env.HERMES_CLI_PATH = fake;
    process.env.HERMES_HOME = hermesHome;
    process.env.FAKE_HERMES_CAPTURE = capture;
    try {
      const first = await postChat({
        model: "hermes-agent",
        toolsEnabled: true,
        toolsModels: ["hermes-agent"],
        visionModels: ["hermes-agent"],
        system: "기본 시스템",
        messages: [{ role: "user", content: "TOOL_TEST 안녕" }],
      });
      expect(requests.length).toBe(0);
      expect(first.errors.length).toBe(0);
      expect(first.deltas.map((e) => e.delta).join("")).toBe("헤르메스 답변");
      const firstDone = first.done[0];
      expect(firstDone.content).toBe("헤르메스 답변");
      expect(firstDone.meta.usage.promptTokens).toBe(30);
      expect(firstDone.meta.usage.completionTokens).toBe(4);
      expect(first.tools.length).toBe(1);
      expect(first.tools[0].tool.name).toBe("terminal");
      expect(first.tools[0].tool.result).toBe("ok");
      const sessionId = firstDone.sessionId as string;

      let db = new Database(dbPath, { readonly: true });
      let sessionRow = db.prepare("select hermes_session_id, model from sessions where id = ?").get(sessionId) as {
        hermes_session_id: string | null;
        model: string;
      };
      let userRows = db
        .prepare("select id, role from messages where session_id = ? order by id")
        .all(sessionId) as { id: number; role: string }[];
      db.close();
      expect(sessionRow.hermes_session_id).toBe("hermes-local-1");
      expect(sessionRow.model).toBe("hermes-agent");
      expect(userRows.map((r) => r.role)).toEqual(["user", "assistant"]);
      const firstArgs = JSON.parse(fs.readFileSync(capture, "utf8").trim().split("\n")[0]) as string[];
      expect(firstArgs.slice(0, 2)).toEqual(["chat", "-q"]);
      expect(firstArgs).toContain("--format");
      expect(firstArgs).toContain("stream-json");
      const firstPrompt = firstArgs[firstArgs.indexOf("-q") + 1];
      expect(firstPrompt).toContain("기본 시스템");
      expect(firstPrompt).toContain("TOOL_TEST 안녕");
      expect(firstArgs).toContain("--yolo");
      expect(firstArgs).not.toContain("--resume");

      const second = await postChat({
        sessionId,
        model: "hermes-agent",
        messages: [
          { role: "user", content: "TOOL_TEST 안녕" },
          { role: "assistant", content: "헤르메스 답변" },
          { role: "user", content: "이어서" },
        ],
      });
      expect(second.done[0].content).toBe("이어서 답변");
      const lines = fs.readFileSync(capture, "utf8").trim().split("\n");
      const secondArgs = JSON.parse(lines[lines.length - 1]) as string[];
      expect(secondArgs).toContain("--resume");
      expect(secondArgs[secondArgs.indexOf("--resume") + 1]).toBe("hermes-local-1");
      const secondPrompt = secondArgs[secondArgs.indexOf("-q") + 1];
      expect(secondPrompt).toBe("이어서");
      expect(secondPrompt).not.toContain("TOOL_TEST 안녕");
      expect(secondPrompt).not.toContain("기본 시스템");

      db = new Database(dbPath, { readonly: true });
      userRows = db
        .prepare("select id, role from messages where session_id = ? order by id")
        .all(sessionId) as { id: number; role: string }[];
      db.close();
      const secondUserId = userRows[2].id;
      const edited = await postChat({
        sessionId,
        model: "hermes-agent",
        editMessage: true,
        fromMessageId: secondUserId,
        messages: [
          { role: "user", content: "TOOL_TEST 안녕" },
          { role: "assistant", content: "헤르메스 답변" },
          { role: "user", content: "수정된 질문" },
        ],
      });
      expect(edited.done[0].content).toBe("수정 답변");
      const editedLines = fs.readFileSync(capture, "utf8").trim().split("\n");
      const editArgs = JSON.parse(editedLines[editedLines.length - 1]) as string[];
      expect(editArgs).not.toContain("--resume");
      const editPrompt = editArgs[editArgs.indexOf("-q") + 1];
      expect(editPrompt).toContain("TOOL_TEST 안녕");
      expect(editPrompt).toContain("수정된 질문");

      db = new Database(dbPath, { readonly: true });
      sessionRow = db.prepare("select hermes_session_id, model from sessions where id = ?").get(sessionId) as {
        hermes_session_id: string | null;
        model: string;
      };
      const editedMessages = db
        .prepare("select role, content from messages where session_id = ? order by id")
        .all(sessionId) as { role: string; content: string }[];
      db.close();
      expect(sessionRow.hermes_session_id).toBe("hermes-local-2");
      expect(editedMessages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
      expect(editedMessages[2].content).toBe("수정된 질문");
      expect(editedMessages[3].content).toBe("수정 답변");

      // Title is derived locally for Hermes (no extra Hermes session call).
      const callsBeforeTitle = fs.readFileSync(capture, "utf8").trim().split("\n").length;
      const titleRes = await titleRoute.POST(
        new Request(`http://localhost:3000/api/sessions/${sessionId}/title`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: "hermes-agent" }),
        }),
        { params: Promise.resolve({ id: sessionId }) },
      );
      expect(titleRes.status).toBe(200);
      const titleJson = (await titleRes.json()) as { session: { title: string } };
      expect(titleJson.session.title).toContain("안녕");
      expect(fs.readFileSync(capture, "utf8").trim().split("\n").length).toBe(callsBeforeTitle);

      // Models list + status route expose Hermes.
      chatHandler = (_body, rec, res) => {
        if (rec.url === "/v1/models") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ data: [{ id: "remote-model" }] }));
          return;
        }
        res.writeHead(500);
        res.end("no");
      };
      const modelsRes = await modelsRoute.GET(
        new Request(`http://localhost:3000/api/models?baseUrl=${encodeURIComponent(`http://127.0.0.1:${port}/v1`)}`),
      );
      const modelsJson = (await modelsRes.json()) as { models: { id: string; provider?: string }[] };
      expect(modelsJson.models.some((m) => m.id === "hermes-agent" && m.provider === "hermes")).toBe(true);
      const statusRes = await hermesStatusRoute.GET(new Request("http://localhost:3000/api/hermes/status"));
      const statusJson = (await statusRes.json()) as { installed: boolean; loggedIn: boolean; profile: string | null };
      expect(statusJson.installed).toBe(true);
      expect(statusJson.loggedIn).toBe(true);
      expect(statusJson.profile).toBe("javis");
    } finally {
      if (prevCli === undefined) delete process.env.HERMES_CLI_PATH;
      else process.env.HERMES_CLI_PATH = prevCli;
      if (prevHome === undefined) delete process.env.HERMES_HOME;
      else process.env.HERMES_HOME = prevHome;
      if (prevCapture === undefined) delete process.env.FAKE_HERMES_CAPTURE;
      else process.env.FAKE_HERMES_CAPTURE = prevCapture;
      fs.rmSync(fake, { force: true });
      fs.rmSync(capture, { force: true });
      fs.rmSync(hermesHome, { recursive: true, force: true });
    }
  });

  it("streams Claude subscription models through the local Claude Code CLI", async () => {
    const fake = path.join(tmpDir, "fake-claude.cjs");
    fs.writeFileSync(
      fake,
      `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "auth") {
  process.stdout.write(JSON.stringify({ loggedIn: true, planTier: "pro", authMethod: "claude.ai" }));
  process.exit(0);
}
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; });
process.stdin.on("end", () => {
  if (process.env.FAKE_CLAUDE_CAPTURE) fs.writeFileSync(process.env.FAKE_CLAUDE_CAPTURE, input);
  const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  send({ type: "system", subtype: "init", model: "claude-sonnet-5-6" });
  send({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "생각 중" } } });
  if (input.includes("TOOL_TEST")) {
    send({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu_1", name: "mcp__kibon__calculate", input: { expression: "1+1" } }] } });
    send({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu_1", content: [{ type: "text", text: "2" }] }] } });
  }
  send({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "클로드 " } } });
  send({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "답변" } } });
  send({ type: "assistant", message: { content: [{ type: "text", text: "클로드 답변" }] } });
  send({ type: "result", result: "클로드 답변", is_error: false, subtype: "success", usage: { input_tokens: 2, cache_creation_input_tokens: 8, cache_read_input_tokens: 2, output_tokens: 3 }, modelUsage: { "claude-sonnet-5-6": {} } });
});
`,
      { mode: 0o755 },
    );
    const capture = path.join(tmpDir, "claude-input.jsonl");
    const prevCli = process.env.CLAUDE_CLI_PATH;
    const prevCapture = process.env.FAKE_CLAUDE_CAPTURE;
    process.env.CLAUDE_CLI_PATH = fake;
    process.env.FAKE_CLAUDE_CAPTURE = capture;
    try {
      const result = await postChat({
        model: "claude-sonnet",
        baseUrl: `http://127.0.0.1:${port}/v1`,
        toolsEnabled: true,
        toolsModels: ["claude-sonnet"],
        visionModels: ["claude-sonnet"],
        messages: [{ role: "user", content: "TOOL_TEST 안녕" }],
      });

      expect(requests.length).toBe(0);
      expect(result.errors.length).toBe(0);
      expect(result.deltas.map((e) => e.delta).join("")).toBe("클로드 답변");
      const done = result.done[0];
      expect(done.content).toBe("클로드 답변");
      expect(done.meta.usage.promptTokens).toBe(12);
      expect(done.meta.usage.completionTokens).toBe(3);
      expect(done.meta.reasoning).toContain("생각 중");
      expect(result.tools.length).toBe(1);
      expect(result.tools[0].tool.name).toBe("calculate");
      expect(result.tools[0].tool.result).toBe("2");
      expect(done.meta.tools[0].name).toBe("calculate");
      expect(fs.readFileSync(capture, "utf8")).toContain("TOOL_TEST 안녕");
    } finally {
      if (prevCli === undefined) delete process.env.CLAUDE_CLI_PATH;
      else process.env.CLAUDE_CLI_PATH = prevCli;
      if (prevCapture === undefined) delete process.env.FAKE_CLAUDE_CAPTURE;
      else process.env.FAKE_CLAUDE_CAPTURE = prevCapture;
      fs.rmSync(fake, { force: true });
      fs.rmSync(capture, { force: true });
    }
  });

  it("edits the attached image through edit_image and appends the Markdown result", async () => {
    if (!fs.existsSync(path.join(ROOT, ".venv", "bin", "python"))) return;
    const sourceName = "__test-edit.png";
    const sourceFile = path.join(UPLOADS, sourceName);
    fs.mkdirSync(UPLOADS, { recursive: true });
    const before = new Set(fs.readdirSync(UPLOADS));
    fs.writeFileSync(sourceFile, tinyPng);
    try {
      chatHandler = (body, _rec, res) => {
        const hasToolResult = body.messages.some((m: any) => m.role === "tool");
        if (!hasToolResult) {
          sse(res, [
            chunk(body.model, {
              tool_calls: [
                {
                  index: 0,
                  id: "edit_1",
                  type: "function",
                  function: { name: "edit_image", arguments: JSON.stringify({ image: "image", preset: "tough" }) },
                },
              ],
            }),
            chunk(body.model, {}, "tool_calls", { prompt_tokens: 5, completion_tokens: 3 }),
          ]);
        } else {
          sse(res, [
            chunk(body.model, { content: "편집 완료" }),
            chunk(body.model, {}, "stop", { prompt_tokens: 5, completion_tokens: 2 }),
          ]);
        }
      };

      const result = await postChat({
        model: "vision-model",
        vision: true,
        toolsEnabled: true,
        messages: [
          {
            role: "user",
            content: `이 사진 좀 터프하게 보정해줘\n\n![pic](/api/uploads/${sourceName})`,
          },
        ],
      });

      expect(result.tools.length).toBe(1);
      expect(result.tools[0].tool.result).toContain("엔진: 필터(Pillow)");
      expect(result.tools[0].tool.result).toMatch(/\/api\/uploads\/edit-/);
      const done = result.done[0];
      expect(done.content).toContain("편집 완료");
      expect(done.content).toMatch(/!\[[^\]]*\]\(\/api\/uploads\/edit-[^)]+\)/);
    } finally {
      fs.rmSync(sourceFile, { force: true });
      for (const name of fs.readdirSync(UPLOADS)) {
        if (!before.has(name) && (name.startsWith("edit-") || name === sourceName)) {
          fs.rmSync(path.join(UPLOADS, name), { force: true });
        }
      }
    }
  });
});

describe("POST /api/chat skill injection", () => {
  it("injects selected skill instructions into the system prompt only when requested", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-chat-skill-"));
    fs.mkdirSync(path.join(dir, "qa-skill"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "qa-skill", "SKILL.md"),
      "---\nname: Kibon API Skill\ndescription: API 테스트 스킬\n---\n항상 마지막 줄에 [스킬 적용]을 붙이세요.",
    );
    const prev = process.env.KIBON_SKILLS_DIRS;
    process.env.KIBON_SKILLS_DIRS = dir;
    try {
      const { listSkills } = await import("@/lib/skills");
      const skill = listSkills().find((s) => s.name === "Kibon API Skill");
      expect(skill).toBeTruthy();
      chatHandler = (body, _rec, res) => {
        sse(res, [
          chunk(body.model, { content: "ok" }),
          chunk(body.model, {}, "stop"),
        ]);
      };
      requests = [];
      const result = await postChat({
        model: "skill-model",
        system: "기본 시스템",
        skillIds: [skill!.id],
        messages: [{ role: "user", content: "안녕" }],
      });
      expect(result.errors.length).toBe(0);
      const sys = requests[0].body.messages.find((m: any) => m.role === "system");
      expect(sys.content).toContain("기본 시스템");
      expect(sys.content).toContain("Kibon API Skill");
      expect(sys.content).toContain("[스킬 적용]");

      requests = [];
      await postChat({
        model: "skill-model",
        system: "기본 시스템",
        messages: [{ role: "user", content: "안녕" }],
      });
      const plainSys = requests[0].body.messages.find((m: any) => m.role === "system");
      expect(plainSys.content).not.toContain("[스킬 적용]");
    } finally {
      if (prev === undefined) delete process.env.KIBON_SKILLS_DIRS;
      else process.env.KIBON_SKILLS_DIRS = prev;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("sessions API", () => {
  it("creates, lists, reads, renames and deletes a session", async () => {
    const created = await sessionsRoute.POST(
      new Request("http://localhost:3000/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "  테스트 대화  ", model: "m1" }),
      }),
    );
    const createdJson = (await created.json()) as { session: { id: string; title: string; model: string } };
    expect(createdJson.session.title).toBe("테스트 대화");
    expect(createdJson.session.model).toBe("m1");
    const id = createdJson.session.id;

    const listRes = await sessionsRoute.GET();
    const list = (await listRes.json()) as { sessions: { id: string }[] };
    expect(list.sessions.some((s) => s.id === id)).toBe(true);

    const readRes = await sessionRoute.GET(new Request("http://localhost:3000/api/sessions/" + id), {
      params: Promise.resolve({ id }),
    });
    expect(readRes.status).toBe(200);
    const readJson = (await readRes.json()) as { session: { id: string }; messages: unknown[] };
    expect(readJson.session.id).toBe(id);
    expect(readJson.messages).toEqual([]);

    const patchRes = await sessionRoute.PATCH(
      new Request("http://localhost:3000/api/sessions/" + id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "새 제목", temperature: 0.5 }),
      }),
      { params: Promise.resolve({ id }) },
    );
    const patchJson = (await patchRes.json()) as { session: { title: string; temperature: number | null } };
    expect(patchJson.session.title).toBe("새 제목");
    expect(patchJson.session.temperature).toBe(0.5);

    const delRes = await sessionRoute.DELETE(new Request("http://localhost:3000/api/sessions/" + id), {
      params: Promise.resolve({ id }),
    });
    expect(delRes.status).toBe(200);

    const missingRes = await sessionRoute.GET(new Request("http://localhost:3000/api/sessions/" + id), {
      params: Promise.resolve({ id }),
    });
    expect(missingRes.status).toBe(404);
  });
});
