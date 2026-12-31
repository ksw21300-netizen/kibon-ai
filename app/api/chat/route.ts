import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, gt } from "drizzle-orm";
import OpenAI from "openai";
import type {
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { trimHistory } from "@/lib/context";
import { db, schema } from "@/lib/db";
import { searchKnowledge } from "@/lib/rag";
import { RESPONSE_STYLES, type MessageMeta, type Settings, type ToolTrace, type Usage } from "@/lib/types";
import { TOOL_DEFINITIONS, runTool } from "@/lib/tools";
import { DEFAULT_BASE_URL, DEFAULT_SYSTEM } from "@/lib/types";

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
const IMAGE_MD_RE = /!\[([^\]]*)\]\((\/api\/uploads\/([^)]+))\)/g;
const MAX_TOOL_STEPS = 5;

type IncomingMessage = { role: "user" | "assistant"; content: string };

type ChatBody = {
  sessionId?: string | null;
  model?: string;
  compareModel?: string;
  system?: string;
  temperature?: number;
  baseUrl?: string;
  apiKey?: string;
  messages?: IncomingMessage[];
  ollama?: boolean;
  contextTokens?: number;
  maxTokens?: number;
  responseStyle?: Settings["responseStyle"];
  keepAlive?: string;
  toolsEnabled?: boolean;
  ragEnabled?: boolean;
  embeddingModel?: string;
  vision?: boolean;
  fromMessageId?: number | null;
  editMessage?: boolean;
};

const toolDefs: ChatCompletionTool[] = TOOL_DEFINITIONS as unknown as ChatCompletionTool[];

export async function POST(request: Request) {
  let body: ChatBody;
  try {
    body = (await request.json()) as ChatBody;
  } catch {
    return Response.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }

  const messages = (body.messages ?? []).filter(
    (m): m is IncomingMessage =>
      (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0,
  );
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") {
    return Response.json({ error: "메시지가 비어 있습니다." }, { status: 400 });
  }

  const model = String(body.model ?? "").trim();
  if (!model) return Response.json({ error: "모델을 먼저 선택하세요." }, { status: 400 });

  const compareModel = String(body.compareModel ?? "").trim();
  const modelList = compareModel && compareModel !== model ? [model, compareModel] : [model];

  const baseUrl = String(body.baseUrl || DEFAULT_BASE_URL);
  const apiKey = String(body.apiKey || "ollama");
  const system = String(body.system ?? DEFAULT_SYSTEM);
  const temperature = typeof body.temperature === "number" ? body.temperature : 0.7;
  const contextTokens = Number(body.contextTokens ?? 8192);
  const maxTokens = Number(body.maxTokens ?? 2048);
  const responseStyle = body.responseStyle ?? "default";
  const keepAlive = String(body.keepAlive ?? "").trim();
  const toolsEnabled = body.toolsEnabled !== false;
  const ragEnabled = Boolean(body.ragEnabled);
  const embeddingModel = String(body.embeddingModel ?? "").trim();
  const vision = Boolean(body.vision);
  const ollama = Boolean(body.ollama);

  // ---- session + user message ----
  const now = new Date();
  let sessionId = body.sessionId ? String(body.sessionId) : null;
  let created = false;

  if (sessionId) {
    const found = db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).get();
    if (!found) sessionId = null;
  }
  if (!sessionId) {
    sessionId = randomUUID();
    created = true;
    db.insert(schema.sessions)
      .values({
        id: sessionId,
        title: makeTitle(last.content),
        model,
        system,
        temperature,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  let userMessageSaved = false;
  const editId = typeof body.fromMessageId === "number" ? body.fromMessageId : null;
  if (editId && sessionId) {
    const existing = db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.id, editId), eq(schema.messages.sessionId, sessionId)))
      .get();
    if (existing && existing.role === "user") {
      // Regenerate / edit: remove everything after the user message, optionally update its text
      db.delete(schema.messages)
        .where(and(eq(schema.messages.sessionId, sessionId), gt(schema.messages.id, editId)))
        .run();
      if (body.editMessage && existing.content !== last.content) {
        db.update(schema.messages).set({ content: last.content }).where(eq(schema.messages.id, editId)).run();
      }
      userMessageSaved = true;
    }
  }
  if (!userMessageSaved) {
    db.insert(schema.messages)
      .values({ sessionId, role: "user", content: last.content, createdAt: now })
      .run();
  }

  db.update(schema.sessions)
    .set({ model, system, temperature, updatedAt: now })
    .where(eq(schema.sessions.id, sessionId))
    .run();

  // ---- system prompt: style + knowledge ----
  const styleHint = RESPONSE_STYLES.find((s) => s.id === responseStyle)?.hint ?? "";
  let systemPrompt = system.trim();
  if (styleHint) systemPrompt = systemPrompt ? `${systemPrompt}\n\n${styleHint}` : styleHint;

  let sources: MessageMeta["sources"] = [];
  let notice: string | null = null;
  if (ragEnabled && embeddingModel) {
    try {
      const query = messages
        .slice(-4)
        .map((m) => m.content)
        .join("\n")
        .slice(-2000);
      const hits = await searchKnowledge({ baseUrl, apiKey, model: embeddingModel, query });
      if (hits.length) {
        sources = hits.map((h) => h.source);
        const context = hits.map((h, i) => `[자료 ${i + 1} — ${h.source.file}]\n${h.content}`).join("\n\n");
        const ragPrompt =
          `아래는 사용자의 지식창고에서 검색한 참고 자료입니다. 질문에 답할 때 이 자료를 우선 활용하고, ` +
          `자료를 사용했으면 파일명을 밝히세요. 자료에 없는 내용은 추측하지 마세요.\n\n${context}`;
        systemPrompt = systemPrompt ? `${systemPrompt}\n\n${ragPrompt}` : ragPrompt;
      }
    } catch (error) {
      notice = error instanceof Error ? error.message : String(error);
    }
  }

  if (!vision && messages.some((m) => m.content.includes("](/api/uploads/"))) {
    const visionNote =
      "선택한 모델은 이미지를 볼 수 없어 이미지 대신 파일 이름만 전달합니다. 사진 내용을 이해하려면 시각(vision) 모델을 사용하세요.";
    notice = notice ? `${notice} ${visionNote}` : visionNote;
  }

  // ---- context trimming + attachment images ----
  const trimmedResult = trimHistory(messages, contextTokens);
  const modelMessages: ChatCompletionMessageParam[] = trimmedResult.messages.map((m) => {
    const built = buildLLMContent(m.content, vision);
    if (typeof built === "string") return { role: m.role, content: built } as ChatCompletionMessageParam;
    return { role: "user", content: built } as ChatCompletionMessageParam;
  });
  const trimmed = trimmedResult.trimmed;

  // ---- stream ----
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      if (notice) send({ type: "notice", message: notice });

      const client = new OpenAI({ baseURL: baseUrl, apiKey: apiKey || "ollama", maxRetries: 1 });

      const tasks = modelList.map((m, streamIndex) =>
        runModel({
          client,
          model: m,
          streamIndex,
          request,
          send,
          sessionId: sessionId as string,
          created,
          baseUrl,
          apiKey,
          systemPrompt,
          modelMessages,
          temperature,
          maxTokens,
          toolsEnabled,
          ollama,
          keepAlive,
          sources,
          trimmed,
        }),
      );

      await Promise.all(tasks);
      closed = true;
      try {
        controller.close();
      } catch {
        // already closed
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

type RunArgs = {
  client: OpenAI;
  model: string;
  streamIndex: number;
  request: Request;
  send: (payload: Record<string, unknown>) => void;
  sessionId: string;
  created: boolean;
  baseUrl: string;
  apiKey: string;
  systemPrompt: string;
  modelMessages: ChatCompletionMessageParam[];
  temperature: number;
  maxTokens: number;
  toolsEnabled: boolean;
  ollama: boolean;
  keepAlive: string;
  sources: NonNullable<MessageMeta["sources"]>;
  trimmed: number;
};

async function runModel(args: RunArgs): Promise<void> {
  const { client, model, streamIndex, request, send } = args;
  const startedAt = Date.now();
  let content = "";
  const tools: ToolTrace[] = [];
  let usage: Usage = {};
  let finishReason: string | null = null;
  let sawReasoning = false;

  const working: ChatCompletionMessageParam[] = [
    ...(args.systemPrompt ? [{ role: "system" as const, content: args.systemPrompt }] : []),
    ...args.modelMessages,
  ];

  try {
    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      finishReason = null;
      sawReasoning = false;
      const useTools = args.toolsEnabled && step < MAX_TOOL_STEPS - 1;
      const requestBody: Record<string, unknown> = {
        model,
        messages: working,
        temperature: args.temperature,
        stream: true,
        stream_options: { include_usage: true },
      };
      if (args.maxTokens > 0) requestBody.max_tokens = args.maxTokens;
      if (useTools) requestBody.tools = toolDefs;
      if (args.ollama && args.keepAlive) requestBody.keep_alive = args.keepAlive;

      const completion = await client.chat.completions.create(
        requestBody as unknown as ChatCompletionCreateParamsStreaming,
        { signal: request.signal },
      );

      let stepContent = "";
      const pendingCalls: { id: string; name: string; arguments: string }[] = [];

      for await (const chunk of completion) {
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        if (chunk.usage) {
          usage = {
            promptTokens: chunk.usage.prompt_tokens,
            completionTokens: chunk.usage.completion_tokens,
          };
        }
        const delta = chunk.choices?.[0]?.delta as
          | {
              content?: string | null;
              reasoning?: string | null;
              reasoning_content?: string | null;
              thinking?: string | null;
              tool_calls?: {
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }[];
            }
          | undefined;
        if (!delta) continue;

        const reasoning = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
        if (reasoning) {
          sawReasoning = true;
          send({ type: "reasoning", stream: streamIndex, delta: reasoning });
        }

        if (delta.content) {
          stepContent += delta.content;
          content += delta.content;
          send({ type: "delta", stream: streamIndex, delta: delta.content });
        }

        for (const tc of delta.tool_calls ?? []) {
          const index = tc.index ?? pendingCalls.length;
          while (pendingCalls.length <= index) pendingCalls.push({ id: "", name: "", arguments: "" });
          const current = pendingCalls[index];
          if (tc.id) current.id = tc.id;
          if (tc.function?.name) current.name += tc.function.name;
          if (tc.function?.arguments) current.arguments += tc.function.arguments;
        }
      }

      const calls = pendingCalls.filter((c) => c.name);
      if (!calls.length) break;

      const normalized = calls.map((c) => ({
        id: c.id || `call_${Math.random().toString(36).slice(2, 10)}`,
        name: c.name,
        arguments: c.arguments || "{}",
      }));
      working.push({
        role: "assistant",
        content: stepContent || null,
        tool_calls: normalized.map((c) => ({
          id: c.id,
          type: "function" as const,
          function: { name: c.name, arguments: c.arguments },
        })),
      });

      for (const call of normalized) {
        const run = runTool(call.name, call.arguments);
        const trace: ToolTrace = { name: call.name, args: run.args, result: run.result.slice(0, 4000) };
        tools.push(trace);
        send({ type: "tool", stream: streamIndex, tool: trace });
        working.push({ role: "tool", tool_call_id: call.id, content: run.result.slice(0, 8000) });
      }
    }

    const meta = buildMeta(usage, startedAt, tools, args.sources, args.trimmed);
    const messageId = saveAssistant(args.sessionId, model, content, meta);
    send({
      type: "done",
      stream: streamIndex,
      sessionId: args.sessionId,
      created: args.created,
      messageId,
      content,
      meta,
    });
    if (!content.trim() && !request.signal.aborted) {
      let message: string;
      if (finishReason === "length" && sawReasoning) {
        const limit = args.maxTokens > 0 ? `(${args.maxTokens})` : "";
        message = `모델이 답변을 쓰기 전에 생각(추론) 과정에서 '최대 답변 토큰'${limit}을 모두 사용했어요. 설정 → 최대 답변 토큰을 늘리거나(예: 4096) 다른 모델을 선택한 뒤 다시 시도하세요.`;
      } else if (finishReason === "length") {
        const limit = args.maxTokens > 0 ? `(${args.maxTokens})` : "";
        message = `모델이 '최대 답변 토큰'${limit} 한도에 걸려 답변을 만들지 못했습니다. 설정 → 최대 답변 토큰을 늘려 보세요.`;
      } else {
        message = "모델이 빈 답변을 보냈습니다. 다시 시도하거나 다른 모델을 선택해 보세요.";
      }
      send({ type: "error", stream: streamIndex, error: message });
    }
  } catch (error) {
    const meta = buildMeta(usage, startedAt, tools, args.sources, args.trimmed);
    if (content.trim()) {
      const messageId = saveAssistant(args.sessionId, model, content, meta);
      send({
        type: "done",
        stream: streamIndex,
        sessionId: args.sessionId,
        created: args.created,
        messageId,
        content,
        meta,
        partial: true,
      });
    }
    if (!request.signal.aborted) {
      send({
        type: "error",
        stream: streamIndex,
        error: friendlyError(error instanceof Error ? error.message : String(error)),
      });
    }
  }
}

function buildMeta(
  usage: Usage,
  startedAt: number,
  tools: ToolTrace[],
  sources: NonNullable<MessageMeta["sources"]>,
  trimmed: number,
): MessageMeta {
  const ms = Date.now() - startedAt;
  const meta: MessageMeta = {};
  if (usage.completionTokens) {
    const tokPerSec = ms > 0 ? Number(((usage.completionTokens / ms) * 1000).toFixed(1)) : undefined;
    meta.usage = { ...usage, ms, tokPerSec };
  } else {
    meta.usage = { ms };
  }
  if (tools.length) meta.tools = tools;
  if (sources.length) meta.sources = sources;
  if (trimmed > 0) meta.trimmed = trimmed;
  return meta;
}

function saveAssistant(sessionId: string, model: string, content: string, meta: MessageMeta): number | null {
  if (!content.trim()) return null;
  const saved = db
    .insert(schema.messages)
    .values({
      sessionId,
      role: "assistant",
      content,
      model,
      meta: JSON.stringify(meta),
      createdAt: new Date(),
    })
    .run();
  return Number(saved.lastInsertRowid);
}

// ---------- attachment helpers ----------

function mimeForFile(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".bmp") return "image/bmp";
  return "image/jpeg";
}

function imageDataUrl(uploadName: string): string | null {
  const safe = path.basename(uploadName);
  const full = path.join(UPLOADS_DIR, safe);
  try {
    if (!fs.existsSync(full)) return null;
    if (fs.statSync(full).size > 8_000_000) return null;
    return `data:${mimeForFile(safe)};base64,${fs.readFileSync(full).toString("base64")}`;
  } catch {
    return null;
  }
}

function stripImages(content: string): string {
  return content
    .replace(IMAGE_MD_RE, (_m, alt) => `(이미지 첨부: ${alt || "image"})`)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

function buildLLMContent(content: string, vision: boolean): string | ContentPart[] {
  if (!content.includes("](/api/uploads/")) return content;
  if (!vision) return stripImages(content);

  const images: string[] = [];
  const text = content
    .replace(IMAGE_MD_RE, (_m, _alt, _url, name: string) => {
      images.push(name);
      return "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const parts: ContentPart[] = [];
  if (text) parts.push({ type: "text", text });
  for (const name of images) {
    const url = imageDataUrl(name);
    if (url) parts.push({ type: "image_url", image_url: { url } });
  }
  if (!parts.length) parts.push({ type: "text", text: "(이미지 첨부)" });
  return parts;
}

// ---------- misc ----------

function makeTitle(text: string): string {
  const title = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return title || "새 대화";
}

function friendlyError(message: string): string {
  if (/connection error|fetch failed|ECONNREFUSED/i.test(message)) {
    return "모델 서버에 연결할 수 없습니다. Ollama가 실행 중인지(또는 서버 주소가 맞는지) 확인하세요.";
  }
  if (/not found|does not exist|404/i.test(message)) {
    return "모델을 찾을 수 없습니다. 모델 이름을 확인하거나 ollama pull 로 먼저 받으세요.";
  }
  if (/401|invalid api key|unauthorized/i.test(message)) {
    return "API 키가 올바르지 않습니다. 설정에서 API 키를 확인하세요.";
  }
  if (/context length|too long/i.test(message)) {
    return "대화가 모델의 컨텍스트 길이를 넘었습니다. 설정에서 '대화 기억 한도'를 줄이거나 새 대화를 시작하세요.";
  }
  if (/rate limit|429/i.test(message)) {
    return "요청이 너무 많습니다. 잠시 후 다시 시도하세요.";
  }
  return message;
}
