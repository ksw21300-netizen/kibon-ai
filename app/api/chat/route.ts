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
import { friendlyClaudeError, runClaudeStreaming } from "@/lib/claude";
import { friendlyCodexError, runCodexStreaming } from "@/lib/codex";
import { buildHermesPrompt, friendlyHermesError, runHermesStreaming } from "@/lib/hermes";
import { trimHistory } from "@/lib/context";
import { db, schema } from "@/lib/db";
import { searchKnowledge } from "@/lib/rag";
import {
  AUTO_MODEL_ID,
  RESPONSE_STYLES,
  isClaudeSubscriptionModel,
  isCodexSubscriptionModel,
  isHermesModel,
  modelDisplayName,
  type MessageMeta,
  type Settings,
  type ToolTrace,
  type Usage,
} from "@/lib/types";
import { buildMemoriesPrompt } from "@/lib/memory";
import { readAgentsMd, resolveWorkingDir } from "@/lib/workspace";
import { getServerSettings, type ServerSettings } from "@/lib/server-settings";
import { gateToolExecution } from "@/lib/approvals";
import { logToolRun } from "@/lib/tool-logs";
import { logUsageEvent } from "@/lib/usage";
import { notifyChatComplete } from "@/lib/notify";
import { getAppToolDefinitions, runAppTool } from "@/lib/app-tools";
import { buildSkillsPrompt, loadSkills } from "@/lib/skills";
import { rememberAppOrigin } from "@/lib/app-origin";
import { TOOL_DEFINITIONS } from "@/lib/tools";
import { DEFAULT_BASE_URL, DEFAULT_SYSTEM } from "@/lib/types";

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
const IMAGE_MD_RE = /!\[([^\]]*)\]\((\/api\/uploads\/([^)]+))\)/g;
const MAX_TOOL_STEPS = 5;
const IMAGE_HINT =
  "이미지 편집 도구(edit_image)를 사용할 수 있습니다. 사용자가 첨부한 사진의 보정·편집을 요청하면 반드시 edit_image를 호출하고, " +
  "결과로 받은 Markdown 이미지(![...](/api/uploads/...))를 최종 답변에 포함해 보여주세요. " +
  "사진 파일명을 모르면 image 값에 \"image\"라고 넣어도 가장 최근에 첨부한 사진을 자동으로 사용합니다. " +
  "프리셋: tough(터프/드라마틱), dramatic, vivid, warm, cool, bw, vintage, soft, clean. " +
  "세부 조정: brightness·contrast·saturation·sharpness(배수, 1=유지), warmth(-0.5~0.5), vignette(0~0.8), grain(0~30), fade(0~0.4), grayscale.";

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
  /** Models (among primary/compare) that support app tools. Overrides toolsEnabled per model. */
  toolsModels?: string[];
  ragEnabled?: boolean;
  embeddingModel?: string;
  vision?: boolean;
  /** Models (among primary/compare) that support vision. Overrides `vision`. */
  visionModels?: string[];
  /** Local vision model that describes attached images for text-only models (Ollama only). */
  visionHelperModel?: string;
  /** Active SKILL.md ids to inject into the system prompt. */
  skillIds?: string[];
  imageBackend?: "filter" | "local";
  imageEndpoint?: string;
  imageModel?: string;
  fromMessageId?: number | null;
  editMessage?: boolean;
  /** Optional working folder (absolute path) for this chat. */
  workingDir?: string | null;
  /** Where the chat was started from (chat, loop, telegram, slack, ...). */
  source?: string;
};

const builtinToolDefs: ChatCompletionTool[] = TOOL_DEFINITIONS as unknown as ChatCompletionTool[];

export async function POST(request: Request) {
  rememberAppOrigin(request);
  const requestStartedAt = Date.now();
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
  const toolsModels = Array.isArray(body.toolsModels)
    ? body.toolsModels.filter((x): x is string => typeof x === "string")
    : null;
  const ragEnabled = Boolean(body.ragEnabled);
  const embeddingModel = String(body.embeddingModel ?? "").trim();
  const ollama = Boolean(body.ollama);
  const visionHelperModel = String(body.visionHelperModel ?? "").trim();
  const visionSet = new Set<string>(
    Array.isArray(body.visionModels)
      ? body.visionModels.filter((x): x is string => typeof x === "string")
      : body.vision
        ? [model]
        : [],
  );
  const imageBackend: "filter" | "local" = body.imageBackend === "local" ? "local" : "filter";
  const imageEndpoint = String(body.imageEndpoint ?? "").trim();
  const imageModel = String(body.imageModel ?? "").trim();
  const source = String(body.source ?? "chat").trim() || "chat";
  const serverSettings = getServerSettings();
  let requestedWorkingDir: string | null | undefined;
  if (body.workingDir === undefined) {
    requestedWorkingDir = undefined;
  } else if (typeof body.workingDir === "string" && body.workingDir.trim()) {
    try {
      requestedWorkingDir = resolveWorkingDir(body.workingDir);
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : "작업 폴더를 찾을 수 없습니다." },
        { status: 400 },
      );
    }
  } else {
    requestedWorkingDir = null;
  }

  // ---- session + user message ----
  const now = new Date();
  let sessionId = body.sessionId ? String(body.sessionId) : null;
  let created = false;
  let previousModel: string | null = null;
  let existingHermesSessionId: string | null = null;
  let sessionTitle = makeTitle(last.content);
  let workingDir: string | null = requestedWorkingDir === undefined ? null : requestedWorkingDir;

  if (sessionId) {
    const found = db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).get();
    if (!found) {
      sessionId = null;
    } else {
      previousModel = found.model;
      existingHermesSessionId = found.hermesSessionId ?? null;
      sessionTitle = found.title || sessionTitle;
      if (requestedWorkingDir === undefined) workingDir = found.workingDir ?? null;
    }
  }
  if (!sessionId) {
    sessionId = randomUUID();
    created = true;
    db.insert(schema.sessions)
      .values({
        id: sessionId,
        title: sessionTitle,
        model,
        system,
        temperature,
        workingDir,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  let userMessageSaved = false;
  let resetHistory = false;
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
      resetHistory = true;
      userMessageSaved = true;
    }
  }
  if (!userMessageSaved) {
    db.insert(schema.messages)
      .values({ sessionId, role: "user", content: last.content, createdAt: now })
      .run();
  }

  const hermesPrimary = isHermesModel(model);
  const carryHermesSessionId =
    hermesPrimary && !created && previousModel === model && !resetHistory ? existingHermesSessionId : null;

  db.update(schema.sessions)
    .set({
      model,
      system,
      temperature,
      workingDir,
      updatedAt: now,
      ...(hermesPrimary ? { hermesSessionId: carryHermesSessionId } : {}),
    })
    .where(eq(schema.sessions.id, sessionId))
    .run();

  // ---- system prompt: style + active skills + knowledge ----
  // Hermes keeps its own SOUL/skills/memory; only pass Kibon add-ons (custom prompt, style,
  // selected skills, knowledge) as extra instructions instead of replacing its system prompt.
  const hermesExtraParts: string[] = [];
  const styleHint = RESPONSE_STYLES.find((s) => s.id === responseStyle)?.hint ?? "";
  let systemPrompt = system.trim();
  if (styleHint) {
    systemPrompt = systemPrompt ? `${systemPrompt}\n\n${styleHint}` : styleHint;
    hermesExtraParts.push(styleHint);
  }
  if (system.trim() && system.trim() !== DEFAULT_SYSTEM) hermesExtraParts.push(system.trim());

  const skillIds = Array.isArray(body.skillIds)
    ? body.skillIds.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  if (skillIds.length > 0) {
    try {
      const selectedSkills = loadSkills(skillIds);
      const skillPrompt = buildSkillsPrompt(selectedSkills);
      if (skillPrompt) {
        systemPrompt = systemPrompt ? `${systemPrompt}\n\n${skillPrompt}` : skillPrompt;
        hermesExtraParts.push(skillPrompt);
      }
    } catch {
      // Missing/unreadable skill files should not block chat.
    }
  }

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
        hermesExtraParts.push(ragPrompt);
      }
    } catch (error) {
      notice = error instanceof Error ? error.message : String(error);
    }
  }

  if (workingDir) {
    const folderNote = `현재 작업 폴더(working directory)는 ${workingDir} 입니다. 파일 읽기/쓰기와 명령 실행 도구는 이 폴더를 기준으로 동작합니다.`;
    systemPrompt = systemPrompt ? `${systemPrompt}\n\n${folderNote}` : folderNote;
    hermesExtraParts.push(folderNote);
    const agentsMd = readAgentsMd(workingDir);
    if (agentsMd) {
      const agentsPrompt = `[AGENTS.md — 작업 폴더 지침]\n${agentsMd}`;
      systemPrompt = systemPrompt ? `${systemPrompt}\n\n${agentsPrompt}` : agentsPrompt;
      hermesExtraParts.push(agentsPrompt);
    }
  }
  const memoriesPrompt = buildMemoriesPrompt({ sessionId, workingDir });
  if (memoriesPrompt) {
    systemPrompt = systemPrompt ? `${systemPrompt}\n\n${memoriesPrompt}` : memoriesPrompt;
    hermesExtraParts.push(memoriesPrompt);
  }

  const hermesExtras = hermesExtraParts.join("\n\n");

  if (messages.some((m) => m.content.includes("](/api/uploads/"))) {
    const blind = modelList.filter(
      (m) =>
        !isClaudeSubscriptionModel(m) &&
        !isCodexSubscriptionModel(m) &&
        !isHermesModel(m) &&
        !visionSet.has(m),
    );
    const bridgeReady = ollama && Boolean(visionHelperModel);
    const blindWithoutBridge = bridgeReady ? [] : blind;
    if (blindWithoutBridge.length) {
      const visionNote = `${blindWithoutBridge.join(", ")} 모델은 이미지를 볼 수 없어 이미지 대신 파일 이름만 전달합니다. 사진 내용을 이해하려면 이미지 인식(vision) 모델을 사용하세요.`;
      notice = notice ? `${notice} ${visionNote}` : visionNote;
    }
  }

  // Most recent attached image (used as a fallback target for edit_image)
  let lastImage: string | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const match = messages[i].content.match(/\/api\/uploads\/[^)\s]+/);
    if (match) {
      lastImage = match[0];
      break;
    }
  }

  // ---- context trimming; attachment images are built per model (vision support differs) ----
  const trimmedResult = trimHistory(messages, contextTokens);
  const trimmed = trimmedResult.trimmed;

  // ---- stream ----
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let primaryDone: { content: string; model: string } | null = null;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        if (
          payload.type === "done" &&
          payload.stream === 0 &&
          typeof payload.content === "string" &&
          payload.content.trim()
        ) {
          primaryDone = {
            content: payload.content,
            model: typeof payload.model === "string" ? payload.model : model,
          };
        }
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      if (notice) send({ type: "notice", message: notice });

      const client = new OpenAI({ baseURL: baseUrl, apiKey: apiKey || "ollama", maxRetries: 1 });
      const appUrl = process.env.KIBON_APP_URL || new URL(request.url).origin;

      let toolDefs: ChatCompletionTool[] = builtinToolDefs;
      const modelAllowsTools = (requested: string, candidate?: string) =>
        toolsEnabled &&
        (!toolsModels ||
          requested === AUTO_MODEL_ID ||
          toolsModels.includes(requested) ||
          (candidate ? toolsModels.includes(candidate) : false));
      const anyModelTools = modelList.some((m) => modelAllowsTools(m));
      if (anyModelTools) {
        try {
          toolDefs = (await getAppToolDefinitions()) as unknown as ChatCompletionTool[];
        } catch {
          toolDefs = builtinToolDefs;
        }
      }

      const hasAttachments = last.content.includes("](/api/uploads/");
      const candidateListFor = (m: string) => resolveModelCandidates(m, last.content, hasAttachments, serverSettings);

      const tasks = modelList.map(async (m, streamIndex) => {
        const candidates = candidateListFor(m);
        let previousLabel = "";
        for (let attempt = 0; attempt < candidates.length; attempt++) {
          const candidate = candidates[attempt];
          const modelToolsEnabled = modelAllowsTools(m, candidate);
          const attemptSend = (payload: Record<string, unknown>) => send(payload);
          const args: RunArgs = {
            client,
            model: candidate,
            streamIndex,
            request,
            send: attemptSend,
            sessionId: sessionId as string,
            created,
            baseUrl,
            apiKey,
            systemPrompt,
            trimmedMessages: trimmedResult.messages,
            visionSet,
            visionHelperModel,
            lastImage,
            temperature,
            maxTokens,
            toolsEnabled: modelToolsEnabled,
            ollama,
            keepAlive,
            imageBackend,
            imageEndpoint,
            imageModel,
            sources,
            trimmed,
            appUrl,
            toolDefs,
            hermesResumeId: candidate === model && hermesPrimary ? carryHermesSessionId : null,
            hermesExtras,
            workingDir,
            workingRoot: workingDir || process.cwd(),
            source,
          };

          if (attempt > 0) {
            send({
              type: "notice",
              message: `${previousLabel} 실패 → ${modelDisplayName(candidate)}로 자동 전환합니다…`,
            });
          }
          send({
            type: "route",
            stream: streamIndex,
            requested: m,
            model: candidate,
            attempt,
            fallback: attempt > 0,
          });

          // Buffer early events so a failed attempt (before any text/tool output) can fall back cleanly.
          let committed = false;
          const buffered: Record<string, unknown>[] = [];
          const emit = (payload: Record<string, unknown>) => {
            if (committed) {
              send(payload);
              return;
            }
            if (
              (payload.type === "delta" && typeof payload.delta === "string" && payload.delta.length > 0) ||
              payload.type === "tool" ||
              (payload.type === "done" && typeof payload.content === "string" && payload.content.trim().length > 0)
            ) {
              committed = true;
              for (const item of buffered) send(item);
              buffered.length = 0;
              send(payload);
              return;
            }
            buffered.push(payload);
          };
          args.send = emit;

          if (isHermesModel(candidate)) await runHermesModel(args);
          else if (isClaudeSubscriptionModel(candidate)) await runClaudeModel(args);
          else if (isCodexSubscriptionModel(candidate)) await runCodexModel(args);
          else await runModel(args);

          if (committed) break;
          if (attempt < candidates.length - 1 && !request.signal.aborted) {
            previousLabel = modelDisplayName(candidate);
            continue;
          }
          // Last attempt (or client aborted): flush whatever happened (done/error) so the UI is informed.
          for (const item of buffered) send(item);
          break;
        }
      });

      await Promise.all(tasks);
      if (
        primaryDone &&
        !request.signal.aborted &&
        source !== "loop" &&
        source !== "telegram" &&
        source !== "slack" &&
        source !== "bot"
      ) {
        const doneInfo = primaryDone as { content: string; model: string };
        void notifyChatComplete({
          sessionTitle,
          model: doneInfo.model,
          preview: doneInfo.content,
          durationMs: Date.now() - requestStartedAt,
          sessionId: sessionId as string,
        }).catch((error) => console.warn("[chat] notify failed:", error instanceof Error ? error.message : error));
      }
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
  trimmedMessages: IncomingMessage[];
  visionSet: Set<string>;
  visionHelperModel: string;
  lastImage?: string;
  temperature: number;
  maxTokens: number;
  toolsEnabled: boolean;
  ollama: boolean;
  keepAlive: string;
  imageBackend: "filter" | "local";
  imageEndpoint: string;
  imageModel: string;
  sources: NonNullable<MessageMeta["sources"]>;
  trimmed: number;
  appUrl: string;
  toolDefs: ChatCompletionTool[];
  hermesResumeId: string | null;
  hermesExtras: string;
  workingDir: string | null;
  workingRoot: string;
  source: string;
};

async function runModel(args: RunArgs): Promise<void> {
  const { client, model, streamIndex, request, send } = args;
  const startedAt = Date.now();
  let content = "";
  const tools: ToolTrace[] = [];
  const usage: Usage = {};
  let finishReason: string | null = null;
  let allReasoning = "";
  let failedError: string | null = null;

  const addUsage = (prompt?: number, completion?: number) => {
    if (prompt) usage.promptTokens = (usage.promptTokens ?? 0) + prompt;
    if (completion) usage.completionTokens = (usage.completionTokens ?? 0) + completion;
  };

  const vision = args.visionSet.has(model);
  const modelMessages = await buildMessagesForModel(args, model, vision, send);
  const effectiveSystemPrompt =
    args.toolsEnabled && IMAGE_HINT
      ? args.systemPrompt
        ? `${args.systemPrompt}\n\n${IMAGE_HINT}`
        : IMAGE_HINT
      : args.systemPrompt;

  const working: ChatCompletionMessageParam[] = [
    ...(effectiveSystemPrompt ? [{ role: "system" as const, content: effectiveSystemPrompt }] : []),
    ...modelMessages,
  ];

  const seenToolCalls = new Map<string, string>();
  let forceNoTools = false;

  try {
    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      finishReason = null;
      const lastStep = step === MAX_TOOL_STEPS - 1;
      if (lastStep && args.toolsEnabled) {
        working.push({
          role: "system",
          content: "도구 호출 한도에 도달했습니다. 더 이상 도구를 호출하지 말고 지금까지의 결과로 최종 답변을 작성하세요.",
        });
      }
      const useTools = args.toolsEnabled && !lastStep && !forceNoTools;
      const requestBody: Record<string, unknown> = {
        model,
        messages: working,
        temperature: args.temperature,
        stream: true,
        stream_options: { include_usage: true },
      };
      if (args.maxTokens > 0) requestBody.max_tokens = args.maxTokens;
      if (useTools) requestBody.tools = args.toolDefs;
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
        if (chunk.usage) addUsage(chunk.usage.prompt_tokens, chunk.usage.completion_tokens);
        const delta = choice?.delta as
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
          if (allReasoning.length < 20000) allReasoning += reasoning;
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

      let duplicated = false;
      for (const call of normalized) {
        const signature = `${call.name}:${call.arguments.replace(/\s+/g, "")}`;
        const previous = seenToolCalls.get(signature);
        if (previous !== undefined) {
          duplicated = true;
          working.push({
            role: "tool",
            tool_call_id: call.id,
            content: `(같은 도구를 같은 인자로 이미 실행했습니다. 결과는 이전과 같습니다.)\n${previous.slice(0, 8000)}`,
          });
          continue;
        }
        const gate = await gateToolExecution({
          sessionId: args.sessionId,
          toolName: call.name,
          args: call.arguments,
          signal: request.signal,
        });
        if (!gate.approved) {
          const rejected = "사용자가 도구 실행을 승인하지 않았습니다.";
          seenToolCalls.set(signature, rejected);
          const trace: ToolTrace = { name: call.name, args: call.arguments, result: rejected };
          tools.push(trace);
          send({ type: "tool", stream: streamIndex, tool: trace });
          logToolRun({
            sessionId: args.sessionId,
            toolName: call.name,
            args: call.arguments,
            result: rejected,
            approved: false,
            source: args.source,
          });
          working.push({ role: "tool", tool_call_id: call.id, content: rejected });
          continue;
        }
        const run = await runAppTool(call.name, call.arguments, {
          root: args.workingRoot,
          sessionId: args.sessionId,
          source: args.source,
          uploadsDir: UPLOADS_DIR,
          imageBackend: args.imageBackend,
          imageEndpoint: args.imageEndpoint,
          imageModel: args.imageModel,
          lastImage: args.lastImage,
        });
        seenToolCalls.set(signature, run.result);
        const trace: ToolTrace = { name: call.name, args: run.args, result: run.result.slice(0, 4000) };
        tools.push(trace);
        send({ type: "tool", stream: streamIndex, tool: trace });
        logToolRun({
          sessionId: args.sessionId,
          toolName: call.name,
          args: run.args,
          result: run.result,
          approved: true,
          source: args.source,
        });
        working.push({ role: "tool", tool_call_id: call.id, content: run.result.slice(0, 8000) });
      }
      if (duplicated) {
        forceNoTools = true;
        working.push({
          role: "system",
          content: "같은 도구를 반복하지 말고 지금까지의 결과로 최종 답변을 작성하세요.",
        });
      }
    }
  } catch (error) {
    failedError = friendlyError(error instanceof Error ? error.message : String(error));
  }

  // Empty answer (commonly a reasoning model using all max_tokens while thinking):
  // retry once with thinking disabled through the Ollama native API.
  if (!content.trim() && !request.signal.aborted && args.ollama) {
    try {
      const retry = await retryWithoutThinking(
        args,
        modelMessages,
        tools,
        send,
        streamIndex,
        effectiveSystemPrompt,
      );
      if (retry.content.trim()) {
        content = retry.content;
        finishReason = retry.doneReason ?? "stop";
        addUsage(retry.promptTokens, retry.completionTokens);
        if (retry.thinking && allReasoning.length < 20000) allReasoning += retry.thinking;
        failedError = null;
      }
    } catch {
      // keep original error / empty-answer handling below
    }
  }

  // Guarantee edited images are visible even if the model forgets the Markdown
  const editedUrls = new Set<string>();
  for (const trace of tools) {
    if (trace.name !== "edit_image") continue;
    for (const match of trace.result.matchAll(/\/api\/uploads\/edit-[^\s)]+/g)) editedUrls.add(match[0]);
  }
  for (const url of editedUrls) {
    if (!content.includes(url)) content += `\n\n![편집된 이미지](${url})`;
  }

  const meta = buildMeta(usage, startedAt, tools, args.sources, args.trimmed, allReasoning);
  const messageId = saveAssistant(args.sessionId, model, content, meta);
  const partial = Boolean(content.trim() && (failedError || request.signal.aborted));
  send({
    type: "done",
    stream: streamIndex,
    sessionId: args.sessionId,
    created: args.created,
    messageId,
    model,
    content,
    meta,
    ...(partial ? { partial: true } : {}),
  });

  if (failedError && content.trim() && !request.signal.aborted) {
    send({ type: "error", stream: streamIndex, error: failedError });
  }

  if (!content.trim() && !request.signal.aborted) {
    let message: string;
    if (failedError) {
      message = failedError;
    } else if (finishReason === "length" && allReasoning.trim()) {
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
  logUsageEvent({
    sessionId: args.sessionId,
    model,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    ms: Date.now() - startedAt,
    source: args.source,
    error: failedError ?? (content.trim() ? null : "빈 답변"),
  });
}

async function finalizeSubscriptionModel(
  args: RunArgs,
  startedAt: number,
  tools: ToolTrace[],
  usage: Usage,
  content: string,
  allReasoning: string,
  failedError: string | null,
  emptyMessage: string,
): Promise<void> {
  const { model, streamIndex, send, request } = args;
  let finalContent = content;

  // Guarantee edited images are visible even if the model forgets the Markdown
  const editedUrls = new Set<string>();
  for (const trace of tools) {
    if (trace.name !== "edit_image") continue;
    for (const match of trace.result.matchAll(/\/api\/uploads\/edit-[^\s)]+/g)) editedUrls.add(match[0]);
  }
  for (const url of editedUrls) {
    if (!finalContent.includes(url)) finalContent += `\n\n![편집된 이미지](${url})`;
  }

  const meta = buildMeta(usage, startedAt, tools, args.sources, args.trimmed, allReasoning);
  const messageId = saveAssistant(args.sessionId, model, finalContent, meta);
  const partial = Boolean(finalContent.trim() && (failedError || request.signal.aborted));
  send({
    type: "done",
    stream: streamIndex,
    sessionId: args.sessionId,
    created: args.created,
    messageId,
    model,
    content: finalContent,
    meta,
    ...(partial ? { partial: true } : {}),
  });

  if (failedError && finalContent.trim() && !request.signal.aborted) {
    send({ type: "error", stream: streamIndex, error: failedError });
  }
  if (!finalContent.trim() && !request.signal.aborted) {
    send({
      type: "error",
      stream: streamIndex,
      error: failedError ?? emptyMessage,
    });
  }
  logUsageEvent({
    sessionId: args.sessionId,
    model,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    ms: Date.now() - startedAt,
    source: args.source,
    error: failedError ?? (finalContent.trim() ? null : emptyMessage),
  });
}

async function runClaudeModel(args: RunArgs): Promise<void> {
  const { model, streamIndex, send, request } = args;
  const startedAt = Date.now();
  const usage: Usage = {};
  let failedError: string | null = null;

  const effectiveSystemPrompt = args.toolsEnabled
    ? args.systemPrompt
      ? `${args.systemPrompt}\n\n${IMAGE_HINT}`
      : IMAGE_HINT
    : args.systemPrompt;

  const result = await runClaudeStreaming({
    model,
    systemPrompt: effectiveSystemPrompt,
    messages: args.trimmedMessages,
    uploadsDir: UPLOADS_DIR,
    appUrl: args.appUrl,
    toolsEnabled: args.toolsEnabled,
    imageBackend: args.imageBackend,
    imageEndpoint: args.imageEndpoint,
    imageModel: args.imageModel,
    lastImage: args.lastImage,
    cwd: args.workingDir || process.cwd(),
    sessionId: args.sessionId,
    signal: request.signal,
    onDelta: (delta) => send({ type: "delta", stream: streamIndex, delta }),
    onReasoning: (delta) => send({ type: "reasoning", stream: streamIndex, delta }),
    onTool: (tool) => {
      send({ type: "tool", stream: streamIndex, tool });
      logToolRun({
        sessionId: args.sessionId,
        toolName: tool.name,
        args: tool.args,
        result: tool.result,
        source: args.source,
      });
    },
  });

  if (result.promptTokens) usage.promptTokens = result.promptTokens;
  if (result.completionTokens) usage.completionTokens = result.completionTokens;
  if (result.error) failedError = friendlyClaudeError(result.error);

  await finalizeSubscriptionModel(
    args,
    startedAt,
    result.tools,
    usage,
    result.content,
    result.reasoning,
    failedError,
    "Claude 모델이 빈 답변을 보냈습니다. 다시 시도해 보세요.",
  );
}

async function runHermesModel(args: RunArgs): Promise<void> {
  const { streamIndex, send, request } = args;
  const startedAt = Date.now();
  const usage: Usage = {};
  let failedError: string | null = null;

  const { prompt, imagePath } = buildHermesPrompt({
    messages: args.trimmedMessages,
    resume: Boolean(args.hermesResumeId),
    extraInstructions: args.hermesExtras,
    uploadsDir: UPLOADS_DIR,
  });

  const result = await runHermesStreaming({
    prompt,
    resumeId: args.hermesResumeId,
    imagePath,
    cwd: args.workingDir || undefined,
    signal: request.signal,
    onDelta: (delta) => send({ type: "delta", stream: streamIndex, delta }),
    onTool: (tool) => {
      send({ type: "tool", stream: streamIndex, tool });
      logToolRun({
        sessionId: args.sessionId,
        toolName: tool.name,
        args: tool.args,
        result: tool.result,
        source: args.source,
      });
    },
  });

  if (result.promptTokens) usage.promptTokens = result.promptTokens;
  if (result.completionTokens) usage.completionTokens = result.completionTokens;
  if (result.error) failedError = friendlyHermesError(result.error);
  if (result.sessionId && !result.error) {
    db.update(schema.sessions)
      .set({ hermesSessionId: result.sessionId })
      .where(eq(schema.sessions.id, args.sessionId))
      .run();
  }

  await finalizeSubscriptionModel(
    args,
    startedAt,
    result.tools,
    usage,
    result.content,
    "",
    failedError,
    "Hermes Agent가 빈 답변을 보냈습니다. 다시 시도해 보세요.",
  );
}

async function runCodexModel(args: RunArgs): Promise<void> {
  const { model, streamIndex, send, request } = args;
  const startedAt = Date.now();
  const usage: Usage = {};
  let failedError: string | null = null;

  const effectiveSystemPrompt = args.toolsEnabled
    ? args.systemPrompt
      ? `${args.systemPrompt}\n\n${IMAGE_HINT}`
      : IMAGE_HINT
    : args.systemPrompt;

  const result = await runCodexStreaming({
    model,
    systemPrompt: effectiveSystemPrompt,
    messages: args.trimmedMessages,
    uploadsDir: UPLOADS_DIR,
    appUrl: args.appUrl,
    toolsEnabled: args.toolsEnabled,
    imageBackend: args.imageBackend,
    imageEndpoint: args.imageEndpoint,
    imageModel: args.imageModel,
    lastImage: args.lastImage,
    cwd: args.workingDir || process.cwd(),
    sessionId: args.sessionId,
    signal: request.signal,
    onDelta: (delta) => send({ type: "delta", stream: streamIndex, delta }),
    onReasoning: (delta) => send({ type: "reasoning", stream: streamIndex, delta }),
    onTool: (tool) => {
      send({ type: "tool", stream: streamIndex, tool });
      logToolRun({
        sessionId: args.sessionId,
        toolName: tool.name,
        args: tool.args,
        result: tool.result,
        source: args.source,
      });
    },
  });

  if (result.promptTokens) usage.promptTokens = result.promptTokens;
  if (result.completionTokens) usage.completionTokens = result.completionTokens;
  if (result.error) failedError = friendlyCodexError(result.error);

  await finalizeSubscriptionModel(
    args,
    startedAt,
    result.tools,
    usage,
    result.content,
    result.reasoning,
    failedError,
    "ChatGPT Codex 모델이 빈 답변을 보냈습니다. 다시 시도해 보세요.",
  );
}

type VisionArgs = Pick<
  RunArgs,
  "baseUrl" | "ollama" | "keepAlive" | "request" | "trimmedMessages" | "visionHelperModel"
>;

/** In-memory cache of vision-helper descriptions keyed by file name/size/mtime. */
const imageDescriptionCache = new Map<string, string>();

async function describeImageWithHelper(args: VisionArgs, name: string): Promise<string | null> {
  const safe = path.basename(name);
  const full = path.join(UPLOADS_DIR, safe);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(full);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > 8_000_000) return null;
  const cacheKey = `${safe}:${stat.size}:${stat.mtimeMs}`;
  const cached = imageDescriptionCache.get(cacheKey);
  if (cached) return cached;

  try {
    const b64 = fs.readFileSync(full).toString("base64");
    const root = args.baseUrl.replace(/\/v1\/?$/, "");
    const body: Record<string, unknown> = {
      model: args.visionHelperModel,
      messages: [
        {
          role: "user",
          content:
            "이 이미지를 한국어로 자세히 설명해 주세요. 이미지 속 글자는 원문 그대로 옮기고, 주요 사물·사람·색감·분위기·구도를 포함하세요. " +
            "사용자가 이 설명을 바탕으로 질문하거나 사진 보정을 요청할 수 있으니 구체적으로 적어 주세요.",
          images: [b64],
        },
      ],
      stream: false,
      think: false,
      options: { temperature: 0.2, num_predict: 2048 },
    };
    if (args.keepAlive) body.keep_alive = args.keepAlive;
    const res = await fetch(`${root}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: args.request.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { message?: { content?: string }; response?: string };
    const description = String(data.message?.content ?? data.response ?? "").trim();
    if (!description) return null;
    imageDescriptionCache.set(cacheKey, description);
    return description;
  } catch {
    return null;
  }
}

/**
 * Build the message list for one model.
 * Vision models receive the actual images; text-only Ollama models get a text description
 * generated by the local vision helper model (e.g. qwen4-hermes + qwen3-vl:8b).
 */
async function buildMessagesForModel(
  args: RunArgs,
  model: string,
  vision: boolean,
  send: (payload: Record<string, unknown>) => void,
): Promise<ChatCompletionMessageParam[]> {
  if (vision) {
    return args.trimmedMessages.map((m) => {
      const built = buildLLMContent(m.content, true);
      if (typeof built === "string") return { role: m.role, content: built } as ChatCompletionMessageParam;
      return { role: "user", content: built } as ChatCompletionMessageParam;
    });
  }

  const hasImages = args.trimmedMessages.some((m) => m.content.includes("](/api/uploads/"));
  const descriptions = new Map<string, string>();
  const canBridge = hasImages && args.ollama && Boolean(args.visionHelperModel);
  if (canBridge) {
    const names: string[] = [];
    for (const m of args.trimmedMessages) {
      for (const match of m.content.matchAll(IMAGE_MD_RE)) {
        const name = match[3];
        if (name && !names.includes(name)) names.push(name);
      }
    }
    send({
      type: "notice",
      message: `${model} 모델이 이미지를 이해할 수 있도록 ${args.visionHelperModel}가 사진을 먼저 읽는 중입니다…`,
    });
    for (const name of names) {
      const description = await describeImageWithHelper(args, name);
      if (description) descriptions.set(name, description);
    }
    const bridgeNote = descriptions.size
      ? `${model} 모델은 이미지를 직접 보지 못해 ${args.visionHelperModel}가 사진을 읽은 설명을 바탕으로 답합니다.`
      : `${model} 모델은 이미지를 직접 보지 못하고 ${args.visionHelperModel}로 이미지를 읽지 못해 파일 이름만 전달합니다.`;
    send({ type: "notice", message: bridgeNote });
  }

  return args.trimmedMessages.map((m) => {
    if (!m.content.includes("](/api/uploads/") || !descriptions.size) {
      const built = buildLLMContent(m.content, false);
      return { role: m.role, content: built } as ChatCompletionMessageParam;
    }
    const content = m.content
      .replace(IMAGE_MD_RE, (_all: string, alt: string, _url: string, name: string) => {
        const description = descriptions.get(name);
        if (!description) return `(이미지 첨부: ${alt || name})`;
        return `\n\n[첨부 이미지: ${alt || name} — ${args.visionHelperModel}가 대신 읽은 내용]\n${description}\n`;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { role: m.role, content: content || "(이미지 첨부)" } as ChatCompletionMessageParam;
  });
}

type NativeMessage = { role: string; content: string; images?: string[] };

function toNativeMessages(messages: ChatCompletionMessageParam[], tools: ToolTrace[]): NativeMessage[] {
  const out: NativeMessage[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push({ role: m.role, content: m.content });
    } else if (Array.isArray(m.content)) {
      const texts: string[] = [];
      const images: string[] = [];
      for (const part of m.content as { type?: string; text?: string; image_url?: { url?: string } }[]) {
        if (part.type === "text" && part.text) texts.push(part.text);
        else if (part.type === "image_url" && part.image_url?.url) {
          const match = part.image_url.url.match(/^data:image\/[^;]+;base64,([\s\S]*)$/);
          if (match) images.push(match[1]);
        }
      }
      out.push({ role: m.role, content: texts.join("\n"), ...(images.length ? { images } : {}) });
    }
  }
  if (tools.length) {
    const traceText = tools.map((t) => `- ${t.name}(${t.args}) → ${t.result.slice(0, 1500)}`).join("\n");
    out.push({ role: "system", content: `참고: 이미 실행한 도구 결과입니다.\n${traceText}` });
  }
  return out;
}

/** Retry an empty/thinking-only answer through Ollama's native /api/chat with think:false. */
async function retryWithoutThinking(
  args: RunArgs,
  modelMessages: ChatCompletionMessageParam[],
  tools: ToolTrace[],
  send: (payload: Record<string, unknown>) => void,
  streamIndex: number,
  systemPrompt = args.systemPrompt,
): Promise<{
  content: string;
  thinking?: string;
  doneReason?: string;
  promptTokens?: number;
  completionTokens?: number;
}> {
  const root = args.baseUrl.replace(/\/v1\/?$/, "");
  const nativeMessages = toNativeMessages(
    [
      ...(systemPrompt ? [{ role: "system" as const, content: systemPrompt }] : []),
      ...modelMessages,
    ],
    tools,
  );
  const nativeBody: Record<string, unknown> = {
    model: args.model,
    messages: nativeMessages,
    stream: true,
    think: false,
    options: {
      temperature: args.temperature,
      ...(args.maxTokens > 0 ? { num_predict: args.maxTokens } : {}),
    },
  };
  if (args.keepAlive) nativeBody.keep_alive = args.keepAlive;

  const res = await fetch(`${root}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(nativeBody),
    signal: args.request.signal,
  });
  if (!res.ok || !res.body) throw new Error(`재시도 실패 (${res.status})`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let thinking = "";
  let doneReason: string | undefined;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    let obj: {
      message?: { content?: string; thinking?: string };
      done?: boolean;
      done_reason?: string;
      error?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    };
    try {
      obj = JSON.parse(line) as typeof obj;
    } catch {
      return;
    }
    if (obj.error) throw new Error(obj.error);
    if (obj.message?.thinking) thinking += obj.message.thinking;
    if (obj.message?.content) {
      content += obj.message.content;
      send({ type: "delta", stream: streamIndex, delta: obj.message.content });
    }
    if (obj.done) {
      doneReason = obj.done_reason;
      promptTokens = obj.prompt_eval_count;
      completionTokens = obj.eval_count;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      handleLine(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
    }
  }
  handleLine(buffer);

  return { content, thinking, doneReason, promptTokens, completionTokens };
}

function buildMeta(
  usage: Usage,
  startedAt: number,
  tools: ToolTrace[],
  sources: NonNullable<MessageMeta["sources"]>,
  trimmed: number,
  reasoning = "",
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
  if (reasoning.trim()) meta.reasoning = reasoning.trim().slice(0, 20000);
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

function resolveModelCandidates(
  requested: string,
  lastUserContent: string,
  hasAttachments: boolean,
  settings: ServerSettings,
): string[] {
  const routing = settings.routing;
  const unique = (list: string[]) => {
    const out: string[] = [];
    for (const item of list) {
      const id = String(item ?? "").trim();
      if (id && !out.includes(id)) out.push(id);
    }
    return out.slice(0, 5);
  };
  if (requested === AUTO_MODEL_ID) {
    const complex = isComplexRequest(lastUserContent, hasAttachments);
    const primary = routing.enabled ? (complex ? routing.preferredModel : routing.localModel) : routing.preferredModel;
    return unique([primary, ...routing.fallbackModels, routing.preferredModel, routing.localModel]);
  }
  if (!routing.enabled) return [requested];
  const known = new Set([routing.preferredModel, routing.localModel, ...routing.fallbackModels]);
  if (!known.has(requested)) return [requested];
  return unique([requested, ...routing.fallbackModels]);
}

function isComplexRequest(text: string, hasAttachments: boolean): boolean {
  if (hasAttachments) return true;
  if (text.length > 220) return true;
  if (/```|\b(function|class|const|let|import|export|refactor|debug|fix|bug|error|api|sql|react|typescript|python)\b/i.test(text)) {
    return true;
  }
  return /코드|함수|리팩터|리팩토링|버그|에러|구현|설계|아키텍처|분석|테스트|번역|요약|작성해|고쳐|수정해|만들어/.test(text);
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
  if (/invalid tool call arguments/i.test(message)) {
    return "모델이 도구 호출 형식을 잘못 만들었습니다(토큰 부족 가능). 최대 답변 토큰을 늘리거나 다시 시도해 보세요.";
  }
  if (/rate limit|429/i.test(message)) {
    return "요청이 너무 많습니다. 잠시 후 다시 시도하세요.";
  }
  if (/timeout|timed out|ETIMEDOUT/i.test(message)) {
    return "모델 응답이 너무 오래 걸려 시간이 초과되었습니다. 다시 시도하거나 더 작은 모델을 사용해 보세요.";
  }
  return message;
}
