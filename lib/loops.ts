import { randomUUID } from "node:crypto";
import { and, desc, eq, isNotNull, lte } from "drizzle-orm";
import { db, schema } from "./db";
import { getAppOrigin } from "./app-origin";
import { notifyLoopComplete } from "./notify";
import {
  DEFAULT_BASE_URL,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_SYSTEM,
  RESPONSE_STYLES,
} from "./types";

export type LoopRow = typeof schema.loops.$inferSelect;
export type LoopRunRow = typeof schema.loopRuns.$inferSelect;

export type LoopScheduleKind = "interval" | "daily";

export type LoopConfig = {
  baseUrl: string;
  apiKey: string;
  system: string;
  temperature: number;
  contextTokens: number;
  maxTokens: number;
  responseStyle: "default" | "concise" | "detailed" | "code";
  keepAlive: string;
  toolsEnabled: boolean;
  ragEnabled: boolean;
  embeddingModel: string;
  imageBackend: "filter" | "local";
  imageEndpoint: string;
  imageModel: string;
  ollama: boolean;
  skillIds: string[];
};

export type LoopInfo = {
  id: string;
  name: string;
  prompt: string;
  scheduleKind: LoopScheduleKind;
  scheduleValue: string;
  model: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  lastSessionId: string | null;
  createdAt: string;
  updatedAt: string;
  configSummary: {
    baseUrl: string;
    toolsEnabled: boolean;
    skillCount: number;
  };
};

export type LoopRunInfo = {
  id: string;
  loopId: string;
  status: "running" | "done" | "error";
  sessionId: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type CreateLoopInput = {
  name?: string;
  prompt: string;
  scheduleKind: string;
  scheduleValue: string;
  model: string;
  config?: unknown;
  enabled?: boolean;
};

export type UpdateLoopInput = {
  name?: string;
  prompt?: string;
  scheduleKind?: string;
  scheduleValue?: string;
  model?: string;
  config?: unknown;
  enabled?: boolean;
};

export class LoopBusyError extends Error {
  constructor() {
    super("이 루프가 이미 실행 중입니다.");
    this.name = "LoopBusyError";
  }
}

export class LoopNotFoundError extends Error {
  constructor() {
    super("루프를 찾을 수 없습니다.");
    this.name = "LoopNotFoundError";
  }
}

type GlobalLoopState = {
  __kibonRunningLoops?: Set<string>;
};
const globalLoopState = globalThis as unknown as GlobalLoopState;
const runningLoops = (globalLoopState.__kibonRunningLoops ??= new Set<string>());

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return fallback;
}

export function normalizeSchedule(kindInput: string, valueInput: string): {
  scheduleKind: LoopScheduleKind;
  scheduleValue: string;
} {
  const kind = String(kindInput ?? "").trim();
  if (kind === "interval") {
    const minutes = Math.floor(Number(String(valueInput ?? "").trim()));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 10080) {
      throw new Error("반복 간격은 1분 이상 7일(10080분) 이하로 입력하세요.");
    }
    return { scheduleKind: "interval", scheduleValue: String(minutes) };
  }
  if (kind === "daily") {
    const match = String(valueInput ?? "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!match) throw new Error("매일 실행 시간은 HH:MM 형식으로 입력하세요 (예: 09:00).");
    return {
      scheduleKind: "daily",
      scheduleValue: `${match[1].padStart(2, "0")}:${match[2]}`,
    };
  }
  throw new Error("지원하지 않는 반복 방식입니다.");
}

/** Next run timestamp. Daily schedules use Asia/Seoul (UTC+9, no DST). */
export function computeNextRunAt(kindInput: string, valueInput: string, from: Date = new Date()): Date {
  const { scheduleKind, scheduleValue } = normalizeSchedule(kindInput, valueInput);
  if (scheduleKind === "interval") {
    const minutes = Number(scheduleValue);
    return new Date(from.getTime() + minutes * 60_000);
  }
  const [hh, mm] = scheduleValue.split(":").map(Number);
  const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
  const seoulNow = new Date(from.getTime() + KST_OFFSET_MS);
  const y = seoulNow.getUTCFullYear();
  const mo = seoulNow.getUTCMonth();
  const d = seoulNow.getUTCDate();
  let candidate = Date.UTC(y, mo, d, hh, mm, 0, 0) - KST_OFFSET_MS;
  if (candidate <= from.getTime()) candidate += 24 * 60 * 60 * 1000;
  return new Date(candidate);
}

export function normalizeLoopConfig(input: unknown): LoopConfig {
  const raw = isRecord(input) ? input : {};
  const style = RESPONSE_STYLES.some((s) => s.id === raw.responseStyle)
    ? (raw.responseStyle as LoopConfig["responseStyle"])
    : "default";
  return {
    baseUrl: String(raw.baseUrl || DEFAULT_BASE_URL).trim() || DEFAULT_BASE_URL,
    apiKey: String(raw.apiKey ?? "ollama"),
    system: String(raw.system ?? DEFAULT_SYSTEM),
    temperature: asNumber(raw.temperature, 0.7),
    contextTokens: Math.max(0, Math.round(asNumber(raw.contextTokens, 8192))),
    maxTokens: Math.max(0, Math.round(asNumber(raw.maxTokens, 2048))),
    responseStyle: style,
    keepAlive: String(raw.keepAlive ?? "5m"),
    toolsEnabled: raw.toolsEnabled !== false,
    ragEnabled: Boolean(raw.ragEnabled),
    embeddingModel: String(raw.embeddingModel || DEFAULT_EMBEDDING_MODEL),
    imageBackend: raw.imageBackend === "local" ? "local" : "filter",
    imageEndpoint: String(raw.imageEndpoint ?? ""),
    imageModel: String(raw.imageModel ?? ""),
    ollama: Boolean(raw.ollama),
    skillIds: Array.isArray(raw.skillIds)
      ? raw.skillIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).slice(0, 20)
      : [],
  };
}

function parseStoredConfig(raw: string): LoopConfig {
  try {
    return normalizeLoopConfig(JSON.parse(raw));
  } catch {
    return normalizeLoopConfig({});
  }
}

export function toLoopInfo(row: LoopRow): LoopInfo {
  const config = parseStoredConfig(row.config);
  return {
    id: row.id,
    name: row.name,
    prompt: row.prompt,
    scheduleKind: row.scheduleKind,
    scheduleValue: row.scheduleValue,
    model: row.model,
    enabled: row.enabled,
    nextRunAt: row.nextRunAt ? row.nextRunAt.toISOString() : null,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    lastSessionId: row.lastSessionId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    configSummary: {
      baseUrl: config.baseUrl,
      toolsEnabled: config.toolsEnabled,
      skillCount: config.skillIds.length,
    },
  };
}

export function toLoopRunInfo(row: LoopRunRow): LoopRunInfo {
  return {
    id: row.id,
    loopId: row.loopId,
    status: row.status,
    sessionId: row.sessionId,
    error: row.error,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export function getLoopRow(id: string): LoopRow | undefined {
  return db.select().from(schema.loops).where(eq(schema.loops.id, id)).get();
}

export function createLoop(input: CreateLoopInput): LoopRow {
  const prompt = String(input.prompt ?? "").trim();
  if (!prompt) throw new Error("루프 프롬프트를 입력하세요.");
  if (prompt.length > 12_000) throw new Error("프롬프트가 너무 깁니다 (12000자 이하).");
  const model = String(input.model ?? "").trim();
  if (!model) throw new Error("루프에서 사용할 모델이 없습니다. 먼저 모델을 선택하세요.");
  const name = (String(input.name ?? "").trim() || prompt.replace(/\s+/g, " ").slice(0, 40)).slice(0, 60);
  const { scheduleKind, scheduleValue } = normalizeSchedule(input.scheduleKind, input.scheduleValue);
  const config = normalizeLoopConfig(input.config);
  const now = new Date();
  const enabled = input.enabled !== false;
  const row: LoopRow = {
    id: randomUUID(),
    name,
    prompt,
    scheduleKind,
    scheduleValue,
    model,
    config: JSON.stringify(config),
    enabled,
    nextRunAt: enabled ? computeNextRunAt(scheduleKind, scheduleValue, now) : null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    lastSessionId: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(schema.loops).values(row).run();
  return row;
}

export function updateLoop(id: string, patch: UpdateLoopInput): LoopRow | null {
  const existing = getLoopRow(id);
  if (!existing) return null;
  const now = new Date();
  const update: Partial<typeof schema.loops.$inferInsert> = { updatedAt: now };

  if (patch.name !== undefined && patch.name.trim()) update.name = patch.name.trim().slice(0, 60);
  if (patch.prompt !== undefined) {
    const prompt = patch.prompt.trim();
    if (!prompt) throw new Error("루프 프롬프트를 입력하세요.");
    if (prompt.length > 12_000) throw new Error("프롬프트가 너무 깁니다 (12000자 이하).");
    update.prompt = prompt;
  }
  if (patch.model !== undefined && patch.model.trim()) update.model = patch.model.trim();
  if (patch.config !== undefined) update.config = JSON.stringify(normalizeLoopConfig(patch.config));

  const scheduleChanged = patch.scheduleKind !== undefined || patch.scheduleValue !== undefined;
  if (scheduleChanged) {
    const schedule = normalizeSchedule(
      patch.scheduleKind ?? existing.scheduleKind,
      patch.scheduleValue ?? existing.scheduleValue,
    );
    update.scheduleKind = schedule.scheduleKind;
    update.scheduleValue = schedule.scheduleValue;
  }

  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
  if (patch.enabled !== undefined) update.enabled = nextEnabled;

  if (!nextEnabled) {
    update.nextRunAt = null;
  } else if (scheduleChanged || !existing.enabled || patch.enabled === true || !existing.nextRunAt) {
    const kind = update.scheduleKind ?? existing.scheduleKind;
    const value = update.scheduleValue ?? existing.scheduleValue;
    update.nextRunAt = computeNextRunAt(kind, value, now);
  }

  db.update(schema.loops).set(update).where(eq(schema.loops.id, id)).run();
  return getLoopRow(id) ?? null;
}

export function deleteLoop(id: string): boolean {
  const existing = getLoopRow(id);
  if (!existing) return false;
  db.delete(schema.loops).where(eq(schema.loops.id, id)).run();
  return true;
}

export function listLoopsWithRuns(): { loops: LoopInfo[]; runs: LoopRunInfo[] } {
  const loopRows = db.select().from(schema.loops).orderBy(desc(schema.loops.createdAt)).all();
  const runRows = db.select().from(schema.loopRuns).orderBy(desc(schema.loopRuns.startedAt)).limit(60).all();
  return { loops: loopRows.map(toLoopInfo), runs: runRows.map(toLoopRunInfo) };
}

/** Claim enabled loops whose next run is due, advancing their next schedule immediately. */
export function claimDueLoops(now: Date = new Date()): LoopRow[] {
  const due = db
    .select()
    .from(schema.loops)
    .where(
      and(
        eq(schema.loops.enabled, true),
        isNotNull(schema.loops.nextRunAt),
        lte(schema.loops.nextRunAt, now),
      ),
    )
    .all();
  const claimed: LoopRow[] = [];
  for (const row of due) {
    const nextRunAt = computeNextRunAt(row.scheduleKind, row.scheduleValue, now);
    const result = db
      .update(schema.loops)
      .set({ nextRunAt })
      .where(
        and(
          eq(schema.loops.id, row.id),
          eq(schema.loops.enabled, true),
          eq(schema.loops.nextRunAt, row.nextRunAt as Date),
        ),
      )
      .run();
    if (result.changes > 0) claimed.push({ ...row, nextRunAt });
  }
  return claimed;
}

export function buildLoopChatBody(row: LoopRow): Record<string, unknown> {
  const config = parseStoredConfig(row.config);
  return {
    sessionId: null,
    model: row.model,
    system: config.system,
    temperature: config.temperature,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    messages: [{ role: "user", content: row.prompt }],
    ollama: config.ollama,
    contextTokens: config.contextTokens,
    maxTokens: config.maxTokens,
    responseStyle: config.responseStyle,
    keepAlive: config.keepAlive,
    toolsEnabled: config.toolsEnabled,
    ragEnabled: config.ragEnabled,
    embeddingModel: config.embeddingModel,
    vision: false,
    imageBackend: config.imageBackend,
    imageEndpoint: config.imageEndpoint,
    imageModel: config.imageModel,
    skillIds: config.skillIds,
  };
}

type ChatSseResult = {
  sessionId: string | null;
  content: string;
  error: string | null;
};

async function consumeChatSse(res: Response): Promise<ChatSseResult> {
  const result: ChatSseResult = { sessionId: null, content: "", error: null };
  if (!res.body) throw new Error("채팅 응답 스트림이 비어 있습니다.");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handleRaw = (raw: string) => {
    const line = raw.split("\n").find((l) => l.startsWith("data: "));
    if (!line) return;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line.slice(6)) as Record<string, unknown>;
    } catch {
      return;
    }
    if (event.type === "done") {
      if (typeof event.sessionId === "string") result.sessionId = event.sessionId;
      if (typeof event.content === "string") result.content = event.content;
    } else if (event.type === "error" && typeof event.error === "string") {
      result.error = event.error;
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      handleRaw(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) handleRaw(buffer);
  return result;
}

function loopErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "루프 실행 시간이 초과되었습니다.";
    return error.message || "루프 실행에 실패했습니다.";
  }
  return String(error);
}

/**
 * Execute one loop run immediately (manual or scheduler) and persist its conversation + run record.
 * Model errors are captured in the run row rather than thrown; only not-found/busy throw.
 */
export async function executeLoop(
  loopId: string,
  options?: { origin?: string; manual?: boolean },
): Promise<{ loop: LoopRow; run: LoopRunRow; sessionId: string | null }> {
  const row = getLoopRow(loopId);
  if (!row) throw new LoopNotFoundError();
  if (!options?.manual && !row.enabled) throw new LoopNotFoundError();
  if (runningLoops.has(loopId)) throw new LoopBusyError();
  runningLoops.add(loopId);

  const runId = randomUUID();
  const startedAt = new Date();
  db.insert(schema.loopRuns)
    .values({ id: runId, loopId, status: "running", startedAt, sessionId: null, error: null, finishedAt: null })
    .run();
  db.update(schema.loops)
    .set({ lastRunAt: startedAt, lastStatus: "running", lastError: null })
    .where(eq(schema.loops.id, loopId))
    .run();

  let status: "done" | "error" = "done";
  let errorMessage: string | null = null;
  let sessionId: string | null = null;
  let content = "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5 * 60_000);
  timeout.unref?.();

  try {
    const origin = (options?.origin || getAppOrigin()).replace(/\/+$/, "");
    const res = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildLoopChatBody(row)),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = "";
      try {
        const data = (await res.json()) as { error?: unknown };
        detail = typeof data.error === "string" ? data.error : "";
      } catch {
        // ignore
      }
      throw new Error(detail || `채팅 요청에 실패했습니다. (${res.status})`);
    }
    const sse = await consumeChatSse(res);
    sessionId = sse.sessionId;
    content = sse.content;
    if (sse.error) {
      status = "error";
      errorMessage = sse.error;
    } else if (!content.trim()) {
      status = "error";
      errorMessage = "루프가 빈 답변을 받았습니다.";
    }
  } catch (error) {
    status = "error";
    errorMessage = loopErrorMessage(error);
  } finally {
    clearTimeout(timeout);
    const finishedAt = new Date();
    if (sessionId) {
      db.update(schema.sessions)
        .set({ title: `루프: ${row.name}`.slice(0, 60), updatedAt: finishedAt })
        .where(eq(schema.sessions.id, sessionId))
        .run();
    }
    db.update(schema.loopRuns)
      .set({ status, sessionId, error: errorMessage, finishedAt })
      .where(eq(schema.loopRuns.id, runId))
      .run();
    db.update(schema.loops)
      .set({
        lastStatus: status,
        lastError: errorMessage,
        lastSessionId: sessionId ?? row.lastSessionId ?? null,
        updatedAt: finishedAt,
      })
      .where(eq(schema.loops.id, loopId))
      .run();
    runningLoops.delete(loopId);
  }

  void notifyLoopComplete({
    loopName: row.name,
    status,
    result: errorMessage ?? content,
  }).catch((error) => console.warn("[loops] notify failed:", error instanceof Error ? error.message : error));

  const updatedLoop = getLoopRow(loopId) ?? row;
  const updatedRun =
    db.select().from(schema.loopRuns).where(eq(schema.loopRuns.id, runId)).get() ??
    ({
      id: runId,
      loopId,
      status,
      sessionId,
      error: errorMessage,
      startedAt,
      finishedAt: new Date(),
    } as LoopRunRow);
  return { loop: updatedLoop, run: updatedRun, sessionId };
}
