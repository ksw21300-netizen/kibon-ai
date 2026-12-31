import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildHermesPrompt,
  friendlyHermesError,
  getHermesStatus,
  listHermesModels,
  runHermesStreaming,
} from "@/lib/hermes";
import { HERMES_MODEL_ID, isHermesModel, modelDisplayName } from "@/lib/types";

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let tmpDir = "";
let uploadsDir = "";
let hermesHome = "";
let fakeCli = "";
let argsLog = "";
let prevCli: string | undefined;
let prevHome: string | undefined;
let prevArgsLog: string | undefined;

const fakeScript = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_HERMES_ARGS) {
  fs.appendFileSync(process.env.FAKE_HERMES_ARGS, JSON.stringify(args) + "\\n");
}
const NL = String.fromCharCode(10);
const send = (o) => process.stdout.write(JSON.stringify(o) + NL);
process.stderr.write("  Bitwarden Secrets Manager: applied 4 secrets" + NL);
const qIndex = args.indexOf("-q");
const prompt = qIndex >= 0 ? String(args[qIndex + 1] || "") : "";
const resumeIndex = args.indexOf("--resume");
const resumeId = resumeIndex >= 0 ? String(args[resumeIndex + 1] || "") : "hermes-session-1";
send({ type: "system", subtype: "init", model: "", session_id: "" });

if (prompt.includes("FAIL_401")) {
  send({ type: "result", session_id: "hermes-failed", exit_code: 1, text: "OpenRouter rejected your API key", tokens: { input: 0, output: 0, total: 0 }, error: "HTTP 401: User not found." });
  process.exit(1);
}
if (prompt.includes("NO_RESULT")) {
  process.stderr.write("Session: local-abc" + NL);
  process.exit(1);
}
if (prompt.includes("FALLBACK_ONLY")) {
  send({ type: "result", session_id: "hermes-fallback", exit_code: 0, text: "결과만 있음", tokens: { input: 5, output: 3, total: 8 } });
  process.exit(0);
}
if (prompt.includes("SLOW_TASK")) {
  send({ type: "text", text: "부분 답변" });
  setInterval(() => {}, 1000);
  return;
}
if (prompt.includes("TOOL_TEST")) {
  send({ type: "tool_use", name: "terminal", tool_call_id: "call_1", input: { command: "date" } });
  send({ type: "tool_result", name: "terminal", tool_call_id: "call_1", output: JSON.stringify({ output: "Thu Dec 31 16:11:46 KST 2026", exit_code: 0, error: null }), is_error: false });
}
if (resumeIndex >= 0) {
  send({ type: "text", text: "이어서 " });
  send({ type: "text", text: "답변" });
  send({ type: "result", session_id: resumeId, exit_code: 0, text: "이어서 답변", tokens: { input: 70, output: 4, total: 74 } });
  process.stderr.write("Session: " + resumeId + NL + "session_id: " + resumeId + NL);
  process.exit(0);
}
send({ type: "text", text: "안녕" });
send({ type: "text", text: "하세요" });
send({ type: "result", session_id: "hermes-session-1", exit_code: 0, text: "안녕하세요", tokens: { input: 42, output: 7, total: 49 } });
process.stderr.write("Session: hermes-session-1" + NL + "session_id: hermes-session-1" + NL);
`;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-hermes-"));
  uploadsDir = path.join(tmpDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, "pic.png"), tinyPng);

  hermesHome = path.join(tmpDir, "hermes-home");
  const profileDir = path.join(hermesHome, "profiles", "javis");
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(hermesHome, "active_profile"), "javis\n");
  fs.writeFileSync(
    path.join(profileDir, "config.yaml"),
    [
      "model:",
      "  default: gpt-6.2-sol",
      "  provider: openai-codex",
      "  base_url: https://chatgpt.com/backend-api/codex",
      "terminal:",
      "  backend: local",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(profileDir, "gateway.lock"), JSON.stringify({ pid: process.pid }));

  fakeCli = path.join(tmpDir, "fake-hermes.cjs");
  fs.writeFileSync(fakeCli, fakeScript, { mode: 0o755 });
  argsLog = path.join(tmpDir, "hermes-args.jsonl");
  prevCli = process.env.HERMES_CLI_PATH;
  prevHome = process.env.HERMES_HOME;
  prevArgsLog = process.env.FAKE_HERMES_ARGS;
  process.env.HERMES_CLI_PATH = fakeCli;
  process.env.HERMES_HOME = hermesHome;
  process.env.FAKE_HERMES_ARGS = argsLog;
});

afterAll(() => {
  if (prevCli === undefined) delete process.env.HERMES_CLI_PATH;
  else process.env.HERMES_CLI_PATH = prevCli;
  if (prevHome === undefined) delete process.env.HERMES_HOME;
  else process.env.HERMES_HOME = prevHome;
  if (prevArgsLog === undefined) delete process.env.FAKE_HERMES_ARGS;
  else process.env.FAKE_HERMES_ARGS = prevArgsLog;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function lastArgs(): string[] {
  const lines = fs.readFileSync(argsLog, "utf8").trim().split("\n");
  return JSON.parse(lines[lines.length - 1]) as string[];
}

describe("hermes agent helpers", () => {
  it("detects the local Hermes CLI/profile and lists the Hermes model", async () => {
    process.env.HERMES_HOME = hermesHome;
    const status = await getHermesStatus();
    expect(status.installed).toBe(true);
    expect(status.loggedIn).toBe(true);
    expect(status.model).toBe("gpt-6.2-sol");
    expect(status.provider).toBe("openai-codex");
    expect(status.profile).toBe("javis");
    expect(status.gatewayRunning).toBe(true);

    const models = await listHermesModels();
    expect(models.map((m) => m.id)).toEqual([HERMES_MODEL_ID]);
    expect(models[0].provider).toBe("hermes");
    expect(models[0].label).toBe("Hermes Agent");
    expect(models[0].capabilities).toEqual(["tools", "vision"]);
    expect(isHermesModel(HERMES_MODEL_ID)).toBe(true);
    expect(isHermesModel("claude-sonnet")).toBe(false);
    expect(modelDisplayName(HERMES_MODEL_ID)).toBe("Hermes Agent");

    const emptyHome = path.join(tmpDir, "empty-hermes");
    fs.mkdirSync(emptyHome, { recursive: true });
    const prev = process.env.HERMES_HOME;
    process.env.HERMES_HOME = emptyHome;
    try {
      const emptyStatus = await getHermesStatus();
      expect(emptyStatus.installed).toBe(true);
      expect(emptyStatus.loggedIn).toBe(false);
      expect(emptyStatus.model).toBeNull();
      expect(emptyStatus.profile).toBeNull();
    } finally {
      process.env.HERMES_HOME = prev;
    }
  });

  it("builds history prompts, resume prompts, extras and image paths", () => {
    const imageContent = "이 사진 설명해줘\n\n![사진](/api/uploads/pic.png)";
    const fresh = buildHermesPrompt({
      messages: [
        { role: "user", content: imageContent },
        { role: "assistant", content: "설명입니다." },
        { role: "user", content: "더 자세히" },
      ],
      extraInstructions: "선택한 스킬 지침",
      uploadsDir,
    });
    expect(fresh.prompt).toContain("[Kibon Chat 추가 지침]");
    expect(fresh.prompt).toContain("선택한 스킬 지침");
    expect(fresh.prompt).toContain("사용자:");
    expect(fresh.prompt).toContain("어시스턴트:");
    expect(fresh.prompt).toContain("더 자세히");
    expect(fresh.prompt).toContain(`(이미지 첨부: 사진 — ${path.join(uploadsDir, "pic.png")})`);
    expect(fresh.prompt).not.toContain("/api/uploads/pic.png");
    expect(fresh.imagePath).toBe(path.join(uploadsDir, "pic.png"));

    const resumed = buildHermesPrompt({
      messages: [
        { role: "user", content: "예전 질문" },
        { role: "assistant", content: "예전 답변" },
        { role: "user", content: "새 질문" },
      ],
      resume: true,
      uploadsDir,
    });
    expect(resumed.prompt).toBe("새 질문");
    expect(resumed.prompt).not.toContain("예전 질문");
    expect(resumed.imagePath).toBeUndefined();

    const single = buildHermesPrompt({ messages: [{ role: "user", content: "안녕" }], uploadsDir });
    expect(single.prompt).toBe("안녕");
  });

  it("streams text, tool traces, usage and session id through the CLI", async () => {
    const deltas: string[] = [];
    const tools: { name: string; args: string; result: string }[] = [];
    const result = await runHermesStreaming({
      prompt: "TOOL_TEST 안녕",
      signal: new AbortController().signal,
      onDelta: (delta) => deltas.push(delta),
      onTool: (tool) => tools.push(tool),
    });

    expect(result.error).toBeNull();
    expect(result.aborted).toBe(false);
    expect(result.content).toBe("안녕하세요");
    expect(deltas.join("")).toBe("안녕하세요");
    expect(result.promptTokens).toBe(42);
    expect(result.completionTokens).toBe(7);
    expect(result.sessionId).toBe("hermes-session-1");
    expect(result.tools).toHaveLength(1);
    expect(tools[0]).toEqual({
      name: "terminal",
      args: JSON.stringify({ command: "date" }),
      result: "Thu Dec 31 16:11:46 KST 2026",
    });

    const args = lastArgs();
    expect(args.slice(0, 5)).toEqual(["chat", "-q", "TOOL_TEST 안녕", "--format", "stream-json"]);
    expect(args).toContain("--yolo");
    expect(args).not.toContain("--resume");

    const resumed = await runHermesStreaming({
      prompt: "계속",
      resumeId: "hermes-session-1",
      imagePath: path.join(uploadsDir, "pic.png"),
      signal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
    });
    expect(resumed.error).toBeNull();
    expect(resumed.content).toBe("이어서 답변");
    expect(resumed.sessionId).toBe("hermes-session-1");
    const resumedArgs = lastArgs();
    expect(resumedArgs).toContain("--resume");
    expect(resumedArgs[resumedArgs.indexOf("--resume") + 1]).toBe("hermes-session-1");
    expect(resumedArgs).toContain("--image");
    expect(resumedArgs[resumedArgs.indexOf("--image") + 1]).toBe(path.join(uploadsDir, "pic.png"));
  });

  it("falls back to result text, reports failures and stops on abort", async () => {
    const fallbackDeltas: string[] = [];
    const fallback = await runHermesStreaming({
      prompt: "FALLBACK_ONLY",
      signal: new AbortController().signal,
      onDelta: (delta) => fallbackDeltas.push(delta),
      onTool: () => {},
    });
    expect(fallback.content).toBe("결과만 있음");
    expect(fallbackDeltas.join("")).toBe("결과만 있음");
    expect(fallback.promptTokens).toBe(5);
    expect(fallback.completionTokens).toBe(3);

    const failed = await runHermesStreaming({
      prompt: "FAIL_401",
      signal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
    });
    expect(failed.content).toBe("");
    expect(failed.error).toContain("401");
    expect(failed.sessionId).toBe("hermes-failed");

    const missingResult = await runHermesStreaming({
      prompt: "NO_RESULT",
      signal: new AbortController().signal,
      onDelta: () => {},
      onTool: () => {},
    });
    expect(missingResult.content).toBe("");
    expect(missingResult.error).toContain("Hermes Agent");
    expect(missingResult.error).not.toContain("Bitwarden");

    const controller = new AbortController();
    const deltas: string[] = [];
    const abortedPromise = runHermesStreaming({
      prompt: "SLOW_TASK",
      signal: controller.signal,
      onDelta: (delta) => {
        deltas.push(delta);
        controller.abort();
      },
      onTool: () => {},
    });
    const aborted = await abortedPromise;
    expect(aborted.aborted).toBe(true);
    expect(aborted.content).toBe("부분 답변");
    expect(deltas.join("")).toBe("부분 답변");
    expect(aborted.error).toBeNull();
  });

  it("maps common Hermes errors to friendly Korean messages", () => {
    expect(friendlyHermesError("HTTP 401: User not found.")).toContain("인증");
    expect(friendlyHermesError("OpenRouter rejected your API key")).toContain("인증");
    expect(friendlyHermesError("ChatGPT Codex token expired")).toContain("ChatGPT/Codex 로그인");
    expect(friendlyHermesError("429 rate limit")).toContain("한도");
    expect(friendlyHermesError("gateway connection failed")).toContain("게이트웨이");
    expect(friendlyHermesError("session not found")).toContain("세션");
    expect(friendlyHermesError("일반 오류")).toBe("일반 오류");
  });
});
