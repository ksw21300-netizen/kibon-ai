import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let tmpDir = "";
let prevDb: string | undefined;
let toolsRoute: typeof import("@/app/api/tools/route");

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-tools-api-"));
  prevDb = process.env.CHAT_DB_PATH;
  process.env.CHAT_DB_PATH = path.join(tmpDir, "chat.db");
  toolsRoute = await import("@/app/api/tools/route");
});

afterAll(() => {
  if (prevDb === undefined) delete process.env.CHAT_DB_PATH;
  else process.env.CHAT_DB_PATH = prevDb;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("tools bridge API", () => {
  it("lists MCP-compatible tool descriptors", async () => {
    const res = await toolsRoute.GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as { tools: { name: string; inputSchema: unknown }[] };
    const names = data.tools.map((t) => t.name);
    expect(names).toContain("calculate");
    expect(names).toContain("edit_image");
    expect(data.tools.find((t) => t.name === "calculate")?.inputSchema).toBeTruthy();
  });

  it("runs a tool through POST", async () => {
    const res = await toolsRoute.POST(
      new Request("http://localhost:3000/api/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "calculate", args: { expression: "6*7" } }),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { result: string; args: string };
    expect(data.result).toBe("42");
    expect(data.args).toContain("6*7");
  });
});
