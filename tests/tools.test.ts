import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calculate, listWorkspaceDirectory, readWorkspaceFile, runTool } from "@/lib/tools";

describe("calculate", () => {
  it("evaluates arithmetic", () => {
    expect(calculate("1 + 2 * 3")).toBe("7");
    expect(calculate("(10 / 4)")).toBe("2.5");
    expect(calculate("2^10")).toBe("1024");
  });

  it("rejects unsafe expressions", () => {
    expect(() => calculate("process.exit()")).toThrow();
    expect(() => calculate("1;2")).toThrow();
    expect(() => calculate("")).toThrow();
  });
});

describe("workspace tools", () => {
  let root: string;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-tools-"));
    fs.writeFileSync(path.join(root, "note.txt"), "hello world");
    fs.mkdirSync(path.join(root, "sub"));
    fs.writeFileSync(path.join(root, "sub", "a.md"), "# A");
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reads a file inside the root", () => {
    expect(readWorkspaceFile("note.txt", root)).toBe("hello world");
  });

  it("blocks path traversal", () => {
    expect(() => readWorkspaceFile("../../etc/passwd", root)).toThrow();
  });

  it("reports missing files as tool errors", async () => {
    const result = await runTool("read_file", { path: "nope.txt" }, root);
    expect(result.result).toMatch(/^오류:/);
  });

  it("lists directories", () => {
    const listing = listWorkspaceDirectory(".", root).split("\n");
    expect(listing).toContain("note.txt");
    expect(listing).toContain("sub/");
  });

  it("runs the current time tool", async () => {
    const result = await runTool("get_current_time", "{}", root);
    expect(result.result).toContain("20");
  });

  it("handles calculate through runTool", async () => {
    const result = await runTool("calculate", JSON.stringify({ expression: "6*7" }), root);
    expect(result.result).toBe("42");
  });
});
