import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildClaudeInputBlocks,
  friendlyClaudeError,
  getClaudeStatus,
  listClaudeModels,
} from "@/lib/claude";
import { CLAUDE_MODELS, isClaudeSubscriptionModel, modelDisplayName } from "@/lib/types";

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let tmpDir = "";
let uploadsDir = "";
let fakeCli = "";
let prevCli: string | undefined;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-claude-"));
  uploadsDir = path.join(tmpDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, "pic.png"), tinyPng);
  fakeCli = path.join(tmpDir, "fake-claude.mjs");
  fs.writeFileSync(
    fakeCli,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "auth") {
  process.stdout.write(JSON.stringify({ loggedIn: true, planTier: "pro", authMethod: "claude.ai" }));
  process.exit(0);
}
process.stdout.write(JSON.stringify({ result: "제목", is_error: false, subtype: "success" }));
`,
    { mode: 0o755 },
  );
  prevCli = process.env.CLAUDE_CLI_PATH;
  process.env.CLAUDE_CLI_PATH = fakeCli;
});

afterAll(() => {
  if (prevCli === undefined) delete process.env.CLAUDE_CLI_PATH;
  else process.env.CLAUDE_CLI_PATH = prevCli;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("claude subscription helpers", () => {
  it("maps friendly display names and detects Claude model ids", () => {
    expect(isClaudeSubscriptionModel("claude-sonnet")).toBe(true);
    expect(isClaudeSubscriptionModel("qwen4-hermes:latest")).toBe(false);
    expect(modelDisplayName("claude-opus")).toBe("Claude Opus");
    expect(modelDisplayName("qwen4-hermes:latest")).toBe("qwen4-hermes:latest");
    expect(CLAUDE_MODELS.map((m) => m.provider)).toEqual(["claude", "claude", "claude"]);
  });

  it("detects the local CLI login and lists subscription models", async () => {
    const status = await getClaudeStatus();
    expect(status.installed).toBe(true);
    expect(status.loggedIn).toBe(true);
    expect(status.plan).toBe("pro");
    const models = await listClaudeModels();
    expect(models.map((m) => m.id)).toEqual(["claude-sonnet", "claude-opus", "claude-haiku"]);
    expect(models.every((m) => m.provider === "claude")).toBe(true);
    expect(models[0].label).toBe("Claude Sonnet");
    expect(models[0].capabilities).toContain("vision");
    expect(models[0].capabilities).toContain("tools");
  });

  it("builds text and native image blocks from the chat history", () => {
    const blocks = buildClaudeInputBlocks(
      [
        { role: "user", content: "이 사진 설명해줘\n\n![사진](/api/uploads/pic.png)" },
        { role: "assistant", content: "설명입니다." },
        { role: "user", content: "더 자세히" },
      ],
      uploadsDir,
    );
    const texts = blocks.filter((b) => b.type === "text").map((b) => (b as { text: string }).text);
    const images = blocks.filter((b) => b.type === "image");
    expect(texts.join("\n")).toContain("사용자:");
    expect(texts.join("\n")).toContain("어시스턴트:");
    expect(texts.join("\n")).toContain("더 자세히");
    expect(images.length).toBe(1);
    expect((images[0] as { source: { media_type: string; data: string } }).source.media_type).toBe("image/png");
    expect((images[0] as { source: { data: string } }).source.data).toBe(tinyPng.toString("base64"));
  });

  it("maps common Claude errors to friendly Korean messages", () => {
    expect(friendlyClaudeError("Please log in with claude auth login")).toContain("로그인");
    expect(friendlyClaudeError("You've hit your usage limit")).toContain("한도");
    expect(friendlyClaudeError("529 overloaded")).toContain("혼잡");
    expect(friendlyClaudeError("일반 오류")).toBe("일반 오류");
  });
});
