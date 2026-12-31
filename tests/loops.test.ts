/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Recorded = { url: string; body: any };

let tmpDir = "";
let dbPath = "";
let openaiServer: http.Server;
let openaiPort = 0;
let proxyServer: http.Server;
let proxyPort = 0;
let proxyUrl = "";
let requests: Recorded[] = [];
let chatRoute: typeof import("@/app/api/chat/route");
let loopsLib: typeof import("@/lib/loops");
let schedulerLib: typeof import("@/lib/loop-scheduler");
let loopsRoute: typeof import("@/app/api/loops/route");
let loopIdRoute: typeof import("@/app/api/loops/[id]/route");
let loopRunRoute: typeof import("@/app/api/loops/[id]/run/route");
let prevDb: string | undefined;
let prevAppUrl: string | undefined;

let seq = 0;
function chunk(model: string, delta: Record<string, unknown>, finish: string | null = null) {
  return {
    id: `chatcmpl-${++seq}`,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function sse(res: http.ServerResponse, frames: Record<string, unknown>[]) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" });
  for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-loops-"));
  dbPath = path.join(tmpDir, "chat.db");
  prevDb = process.env.CHAT_DB_PATH;
  prevAppUrl = process.env.KIBON_APP_URL;
  process.env.CHAT_DB_PATH = dbPath;

  openaiServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: any = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    requests.push({ url: req.url ?? "", body });
    if (body?.model === "fail-model") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "테스트 모델 오류" } }));
      return;
    }
    sse(res, [
      chunk(body?.model ?? "test-model", { content: "루프 응답입니다." }),
      chunk(body?.model ?? "test-model", {}, "stop"),
    ]);
  });
  await new Promise<void>((resolve) => openaiServer.listen(0, "127.0.0.1", resolve));
  openaiPort = (openaiServer.address() as AddressInfo).port;

  chatRoute = await import("@/app/api/chat/route");
  loopsLib = await import("@/lib/loops");
  schedulerLib = await import("@/lib/loop-scheduler");
  loopsRoute = await import("@/app/api/loops/route");
  loopIdRoute = await import("@/app/api/loops/[id]/route");
  loopRunRoute = await import("@/app/api/loops/[id]/run/route");

  // Local proxy that forwards /api/chat to the real route handler (keeps loop runs end-to-end).
  proxyServer = http.createServer(async (req, res) => {
    if (req.method === "POST" && req.url === "/api/chat") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const raw = Buffer.concat(chunks).toString("utf8");
      const response = await chatRoute.POST(
        new Request(`${proxyUrl}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: raw,
        }),
      );
      res.writeHead(response.status, {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
      });
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
      }
      res.end();
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise<void>((resolve) => proxyServer.listen(0, "127.0.0.1", resolve));
  proxyPort = (proxyServer.address() as AddressInfo).port;
  proxyUrl = `http://127.0.0.1:${proxyPort}`;
  process.env.KIBON_APP_URL = proxyUrl;
});

afterAll(async () => {
  await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  await new Promise<void>((resolve) => openaiServer.close(() => resolve()));
  if (prevDb === undefined) delete process.env.CHAT_DB_PATH;
  else process.env.CHAT_DB_PATH = prevDb;
  if (prevAppUrl === undefined) delete process.env.KIBON_APP_URL;
  else process.env.KIBON_APP_URL = prevAppUrl;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function testConfig(overrides: Record<string, unknown> = {}) {
  return {
    baseUrl: `http://127.0.0.1:${openaiPort}/v1`,
    apiKey: "test",
    system: "루프 테스트 시스템",
    temperature: 0.1,
    maxTokens: 128,
    toolsEnabled: false,
    ragEnabled: false,
    ollama: false,
    skillIds: [],
    ...overrides,
  };
}

describe("loop schedules", () => {
  it("validates and normalizes schedules", () => {
    expect(loopsLib.normalizeSchedule("interval", "15")).toEqual({ scheduleKind: "interval", scheduleValue: "15" });
    expect(loopsLib.normalizeSchedule("daily", "9:05")).toEqual({ scheduleKind: "daily", scheduleValue: "09:05" });
    expect(() => loopsLib.normalizeSchedule("interval", "0")).toThrow();
    expect(() => loopsLib.normalizeSchedule("interval", "10081")).toThrow();
    expect(() => loopsLib.normalizeSchedule("daily", "24:00")).toThrow();
    expect(() => loopsLib.normalizeSchedule("weekly", "1")).toThrow();
  });

  it("computes interval and daily Asia/Seoul next runs", () => {
    const from = new Date("2026-01-01T00:30:00.000Z"); // 09:30 KST
    expect(loopsLib.computeNextRunAt("interval", "90", from).toISOString()).toBe("2026-01-01T02:00:00.000Z");
    // 09:00 KST already passed -> next day 09:00 KST
    expect(loopsLib.computeNextRunAt("daily", "09:00", from).toISOString()).toBe("2026-01-02T00:00:00.000Z");
    // 10:00 KST is later today
    expect(loopsLib.computeNextRunAt("daily", "10:00", from).toISOString()).toBe("2026-01-01T01:00:00.000Z");
    // exact match rolls to tomorrow
    expect(
      loopsLib.computeNextRunAt("daily", "09:00", new Date("2026-01-01T00:00:00.000Z")).toISOString(),
    ).toBe("2026-01-02T00:00:00.000Z");
  });
});

describe("loops API", () => {
  it("creates, validates, toggles, updates and deletes loops", async () => {
    const badRes = await loopsRoute.POST(
      new Request(`${proxyUrl}/api/loops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "", scheduleKind: "interval", scheduleValue: "10", model: "m" }),
      }),
    );
    expect(badRes.status).toBe(400);

    const badSchedule = await loopsRoute.POST(
      new Request(`${proxyUrl}/api/loops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "x", scheduleKind: "interval", scheduleValue: "0", model: "m" }),
      }),
    );
    expect(badSchedule.status).toBe(400);

    const createRes = await loopsRoute.POST(
      new Request(`${proxyUrl}/api/loops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "API 루프",
          prompt: "API 프롬프트",
          scheduleKind: "daily",
          scheduleValue: "9:30",
          model: "loop-model",
          config: testConfig({ skillIds: ["skill-1"] }),
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { loop: any };
    expect(created.loop.name).toBe("API 루프");
    expect(created.loop.scheduleValue).toBe("09:30");
    expect(created.loop.enabled).toBe(true);
    expect(created.loop.nextRunAt).toBeTruthy();
    expect(created.loop.configSummary.skillCount).toBe(1);

    const listRes = await loopsRoute.GET(new Request(`${proxyUrl}/api/loops`));
    const listData = (await listRes.json()) as { loops: any[]; runs: any[] };
    expect(listData.loops.some((l) => l.id === created.loop.id)).toBe(true);

    const disableRes = await loopIdRoute.PATCH(
      new Request(`${proxyUrl}/api/loops/${created.loop.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      }),
      { params: Promise.resolve({ id: created.loop.id }) },
    );
    expect(disableRes.status).toBe(200);
    const disabled = (await disableRes.json()) as { loop: any };
    expect(disabled.loop.enabled).toBe(false);
    expect(disabled.loop.nextRunAt).toBeNull();

    const enableRes = await loopIdRoute.PATCH(
      new Request(`${proxyUrl}/api/loops/${created.loop.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      }),
      { params: Promise.resolve({ id: created.loop.id }) },
    );
    const enabled = (await enableRes.json()) as { loop: any };
    expect(enabled.loop.enabled).toBe(true);
    expect(enabled.loop.nextRunAt).toBeTruthy();

    const delRes = await loopIdRoute.DELETE(
      new Request(`${proxyUrl}/api/loops/${created.loop.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: created.loop.id }) },
    );
    expect(delRes.status).toBe(200);
    const missingDel = await loopIdRoute.DELETE(
      new Request(`${proxyUrl}/api/loops/${created.loop.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: created.loop.id }) },
    );
    expect(missingDel.status).toBe(404);

    const missingRun = await loopRunRoute.POST(
      new Request(`${proxyUrl}/api/loops/missing/run`, { method: "POST" }),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(missingRun.status).toBe(404);
  });
});

describe("loop execution", () => {
  it("runs manually via /api/chat, saves the session as a loop conversation, and keeps nextRunAt", async () => {
    requests = [];
    const loop = loopsLib.createLoop({
      name: "수동 루프",
      prompt: "수동 프롬프트를 실행해줘",
      scheduleKind: "interval",
      scheduleValue: "60",
      model: "loop-model",
      config: testConfig({ skillIds: ["dummy-skill"] }),
    });
    const nextBefore = loopsLib.getLoopRow(loop.id)!.nextRunAt!.toISOString();

    const res = await loopRunRoute.POST(
      new Request(`${proxyUrl}/api/loops/${loop.id}/run`, { method: "POST" }),
      { params: Promise.resolve({ id: loop.id }) },
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { loop: any; run: any; sessionId: string };
    expect(data.run.status).toBe("done");
    expect(data.run.error).toBeNull();
    expect(data.sessionId).toBeTruthy();
    expect(data.loop.lastStatus).toBe("done");
    expect(data.loop.lastSessionId).toBe(data.sessionId);

    // The request to the model got the loop prompt and stored config.
    expect(requests.length).toBe(1);
    expect(requests[0].url).toBe("/v1/chat/completions");
    expect(requests[0].body.model).toBe("loop-model");
    const userMsg = requests[0].body.messages.find((m: any) => m.role === "user");
    expect(userMsg.content).toBe("수동 프롬프트를 실행해줘");

    const db = (await import("@/lib/db")).db;
    const schema = (await import("@/lib/db")).schema;
    const { eq } = await import("drizzle-orm");
    const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, data.sessionId)).get();
    expect(session?.title).toBe("루프: 수동 루프");
    const messages = db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.sessionId, data.sessionId))
      .all()
      .sort((a, b) => a.id - b.id);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[0].content).toBe("수동 프롬프트를 실행해줘");
    expect(messages[1].content).toContain("루프 응답입니다.");

    // Manual run must not change schedule.
    expect(loopsLib.getLoopRow(loop.id)!.nextRunAt!.toISOString()).toBe(nextBefore);

    const { loops, runs } = loopsLib.listLoopsWithRuns();
    expect(runs.some((r) => r.loopId === loop.id && r.status === "done" && r.sessionId === data.sessionId)).toBe(true);
    expect(loops.find((l) => l.id === loop.id)?.lastSessionId).toBe(data.sessionId);
  });

  it("auto-runs due loops from the scheduler tick, advances nextRunAt, and does not double-run", async () => {
    requests = [];
    const loop = loopsLib.createLoop({
      name: "자동 루프",
      prompt: "자동 프롬프트를 실행해줘",
      scheduleKind: "interval",
      scheduleValue: "60",
      model: "loop-model",
      config: testConfig(),
    });
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    db.update(schema.loops)
      .set({ nextRunAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.loops.id, loop.id))
      .run();

    await schedulerLib.tickLoopScheduler();

    let row = loopsLib.getLoopRow(loop.id)!;
    for (let i = 0; i < 120 && row.lastStatus !== "done"; i++) {
      await sleep(25);
      row = loopsLib.getLoopRow(loop.id)!;
    }
    expect(row.lastStatus).toBe("done");
    expect(row.lastError).toBeNull();
    expect(row.lastSessionId).toBeTruthy();
    const nextRun = row.nextRunAt!.getTime();
    expect(nextRun).toBeGreaterThan(Date.now() - 1000);
    expect(nextRun).toBeLessThanOrEqual(Date.now() + 61 * 60_000);

    const runs = db.select().from(schema.loopRuns).where(eq(schema.loopRuns.loopId, loop.id)).all();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("done");
    expect(runs[0].sessionId).toBe(row.lastSessionId);
    expect(runs[0].finishedAt).toBeTruthy();

    const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, row.lastSessionId!)).get();
    expect(session?.title).toBe("루프: 자동 루프");
    expect(requests.length).toBe(1);

    // A second tick should not run it again because nextRunAt is in the future.
    await schedulerLib.tickLoopScheduler();
    await sleep(100);
    const runsAfter = db.select().from(schema.loopRuns).where(eq(schema.loopRuns.loopId, loop.id)).all();
    expect(runsAfter).toHaveLength(1);
  });

  it("records model errors in the run and loop status", async () => {
    const loop = loopsLib.createLoop({
      name: "오류 루프",
      prompt: "실패하는 모델로 실행",
      scheduleKind: "interval",
      scheduleValue: "60",
      model: "fail-model",
      config: testConfig(),
    });
    const result = await loopsLib.executeLoop(loop.id, { origin: proxyUrl, manual: true });
    expect(result.run.status).toBe("error");
    expect(result.run.error).toBeTruthy();
    const row = loopsLib.getLoopRow(loop.id)!;
    expect(row.lastStatus).toBe("error");
    expect(row.lastError).toBeTruthy();
  });
});
