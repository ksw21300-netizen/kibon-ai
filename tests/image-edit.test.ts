import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  IMAGE_PRESETS,
  editImage,
  pythonBin,
  resolveUploadImage,
} from "@/lib/image-edit";

const ROOT = process.cwd();
let uploadsDir = "";
let hasPillow = false;
const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

beforeAll(() => {
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-edit-"));
  fs.writeFileSync(path.join(uploadsDir, "src.png"), tinyPng);
  try {
    execFileSync(pythonBin(ROOT), ["-c", "import PIL"], { stdio: "ignore" });
    hasPillow = true;
  } catch {
    hasPillow = false;
  }
});

afterAll(() => {
  fs.rmSync(uploadsDir, { recursive: true, force: true });
});

describe("resolveUploadImage", () => {
  it("resolves a file name or /api/uploads URL", () => {
    expect(resolveUploadImage("src.png", uploadsDir).name).toBe("src.png");
    expect(resolveUploadImage("/api/uploads/src.png", uploadsDir).name).toBe("src.png");
    expect(resolveUploadImage("![x](/api/uploads/src.png)", uploadsDir).name).toBe("src.png");
  });

  it("reports missing files with available attachments", () => {
    expect(() => resolveUploadImage("nope.png", uploadsDir)).toThrow(/이미지를 찾을 수 없습니다.*src\.png/);
  });
});

describe("editImage (Pillow filter backend)", () => {
  it("exposes the documented presets", () => {
    expect(IMAGE_PRESETS).toContain("tough");
    expect(IMAGE_PRESETS).toContain("clean");
  });

  it("applies a preset and writes a JPEG upload", async () => {
    if (!hasPillow) return;
    const result = await editImage("src.png", { uploadsDir, root: ROOT, preset: "tough" });
    expect(result.engine).toBe("filter");
    expect(result.preset).toBe("tough");
    expect(result.url).toMatch(/^\/api\/uploads\/edit-/);
    const out = path.join(uploadsDir, result.file);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.readFileSync(out).subarray(0, 2).toString("hex")).toBe("ffd8");
    expect(result.applied?.contrast ?? 0).toBeGreaterThan(1);
  });

  it("uses fallbackImage when the requested name is missing", async () => {
    if (!hasPillow) return;
    const result = await editImage("missing.png", {
      uploadsDir,
      root: ROOT,
      preset: "bw",
      fallbackImage: "src.png",
    });
    expect(result.file).toMatch(/^edit-/);
    expect(fs.existsSync(path.join(uploadsDir, result.file))).toBe(true);
  });

  it("rejects unknown presets", async () => {
    await expect(editImage("src.png", { uploadsDir, root: ROOT, preset: "nope" })).rejects.toThrow(/알 수 없는 프리셋/);
  });
});

describe("editImage (optional local model backend)", () => {
  let server: http.Server;
  let endpoint = "";
  let mode: "ok" | "fail" = "ok";
  let lastBody = "";

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      lastBody = Buffer.concat(chunks).toString("utf8");
      if (mode === "fail") {
        res.writeHead(500);
        res.end("boom");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ b64_json: tinyPng.toString("base64") }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("calls /images/edits and saves the returned image", async () => {
    mode = "ok";
    const result = await editImage("src.png", {
      uploadsDir,
      root: ROOT,
      backend: "local",
      endpoint,
      model: "image-edit",
      preset: "tough",
    });
    expect(result.engine).toBe("local");
    expect(result.file).toMatch(/^edit-.*\.png$/);
    expect(lastBody).toContain("tough and dramatic");
    expect(lastBody).toContain("image-edit");
    expect(fs.existsSync(path.join(uploadsDir, result.file))).toBe(true);
  });

  it("falls back to the filter backend when the local server fails", async () => {
    if (!hasPillow) return;
    mode = "fail";
    const result = await editImage("src.png", {
      uploadsDir,
      root: ROOT,
      backend: "local",
      endpoint,
      preset: "vivid",
    });
    expect(result.engine).toBe("filter");
    expect(result.note).toMatch(/필터로 대체/);
    expect(fs.existsSync(path.join(uploadsDir, result.file))).toBe(true);
  });
});
