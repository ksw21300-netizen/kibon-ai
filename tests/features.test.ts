import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

let tmpDir = "";
let dbPath = "";
let uploadsDir = "";
let backupDir = "";
let embedServer: http.Server;
let embedUrl = "";
const prevEnv: Record<string, string | undefined> = {};

async function waitFor<T>(fn: () => T | Promise<T>, predicate: (v: T) => boolean, timeoutMs = 3000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (predicate(value)) return value;
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
}

function makeXlsxBuffer(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "xl/sharedStrings.xml",
    `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<si><t>이름</t></si><si><t>값</t></si><si><t>사과 &amp; 배</t></si></sst>`,
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
      `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>42</v></c></row>` +
      `<row r="3"><c r="A3" t="inlineStr"><is><t>직접입력</t></is></c><c r="B3" t="b"><v>1</v></c></row>` +
      `</sheetData></worksheet>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-features-"));
  dbPath = path.join(tmpDir, "chat.db");
  uploadsDir = path.join(tmpDir, "uploads");
  backupDir = path.join(tmpDir, "backups");
  fs.mkdirSync(uploadsDir, { recursive: true });

  embedServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}") as { input?: string[] };
      const inputs = Array.isArray(body.input) ? body.input : [];
      const vec = (text: string) => {
        if (/고양이|cat/i.test(text)) return [1, 0, 0];
        if (/강아지|dog/i.test(text)) return [0, 1, 0];
        return [0, 0, 1];
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: inputs.map((text, index) => ({ index, embedding: vec(text) })) }));
    });
  });
  await new Promise<void>((resolve) => embedServer.listen(0, "127.0.0.1", resolve));
  embedUrl = `http://127.0.0.1:${(embedServer.address() as AddressInfo).port}/v1`;

  const keys = ["CHAT_DB_PATH", "KIBON_BACKUP_DIR", "KIBON_UPLOADS_DIR", "KIBON_EMBED_BASE_URL", "KIBON_EMBED_MODEL"];
  for (const k of keys) prevEnv[k] = process.env[k];
  process.env.CHAT_DB_PATH = dbPath;
  process.env.KIBON_BACKUP_DIR = backupDir;
  process.env.KIBON_UPLOADS_DIR = uploadsDir;
  process.env.KIBON_EMBED_BASE_URL = embedUrl;
  process.env.KIBON_EMBED_MODEL = "test-embed";
});

afterAll(() => {
  embedServer?.close();
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("workspace helpers", () => {
  it("reads AGENTS.md, browses folders and returns git diff", async () => {
    const { browseWorkspace, getWorkspaceDiff, readAgentsMd, resolveWorkingDir } = await import("@/lib/workspace");
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-ws-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
      fs.mkdirSync(path.join(repo, "docs"), { recursive: true });
      fs.writeFileSync(path.join(repo, "docs", "a.md"), "old line\n");
      fs.writeFileSync(path.join(repo, "AGENTS.md"), "# Rules\nAlways test.\n");
      execFileSync("git", ["add", "."], { cwd: repo });
      execFileSync("git", ["commit", "-qm", "init"], { cwd: repo });
      fs.writeFileSync(path.join(repo, "docs", "a.md"), "new line\n");
      fs.writeFileSync(path.join(repo, "new.txt"), "brand new\n");

      expect(resolveWorkingDir(repo)).toBe(repo);
      expect(resolveWorkingDir("~")).toBe(os.homedir());
      expect(readAgentsMd(repo)).toContain("Always test.");
      const browse = browseWorkspace(repo);
      expect(browse.hasAgentsMd).toBe(true);
      expect(browse.entries.some((e) => e.name === "docs")).toBe(true);
      expect(browse.parent).toBe(path.dirname(repo));

      const diff = await getWorkspaceDiff(repo);
      expect(diff.isGit).toBe(true);
      expect(diff.hasAgentsMd).toBe(true);
      expect(diff.files.some((f) => f.path === "docs/a.md" && f.status === "수정")).toBe(true);
      expect(diff.files.some((f) => f.path === "new.txt" && f.untracked)).toBe(true);
      expect(diff.diff).toContain("-old line");
      expect(diff.diff).toContain("+new line");
      expect(diff.diff).toContain("+brand new");

      const summary = await getWorkspaceDiff(repo, true);
      expect(summary.files.length).toBeGreaterThanOrEqual(2);
      expect(summary.diff).toBe("");

      const plain = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-plain-"));
      try {
        const notGit = await getWorkspaceDiff(plain);
        expect(notGit.isGit).toBe(false);
        expect(notGit.files).toEqual([]);
      } finally {
        fs.rmSync(plain, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("workspace file tree & preview API", () => {
  it("lists files safely and previews markdown, code, image, binary and raw downloads", async () => {
    const {
      getWorkspaceFilePreview,
      getWorkspaceRawFile,
      listWorkspaceTree,
    } = await import("@/lib/workspace");
    const treeRoute = await import("@/app/api/workspace/tree/route");
    const fileRoute = await import("@/app/api/workspace/file/route");
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-files-"));
    try {
      fs.mkdirSync(path.join(repo, "src"), { recursive: true });
      fs.mkdirSync(path.join(repo, "node_modules", "pkg"), { recursive: true });
      fs.writeFileSync(path.join(repo, "notes.md"), "# Hello\n\n본문");
      fs.writeFileSync(path.join(repo, "src", "app.ts"), "export const x: number = 1;\n");
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
      fs.writeFileSync(path.join(repo, "image.png"), png);
      fs.writeFileSync(path.join(repo, "data.bin"), Buffer.from([0, 1, 2, 3, 0, 255]));
      fs.writeFileSync(path.join(repo, "big.txt"), "a".repeat(300_050));
      fs.writeFileSync(path.join(repo, "node_modules", "pkg", "index.js"), "module.exports = 1;");

      const tree = listWorkspaceTree(repo);
      expect(tree.dir).toBe(repo);
      expect(tree.files.some((f) => f.path === "notes.md")).toBe(true);
      expect(tree.files.some((f) => f.path === "src/app.ts")).toBe(true);
      expect(tree.files.some((f) => f.path.includes("node_modules"))).toBe(false);
      expect(tree.files.some((f) => f.path === "image.png" && f.size === png.length)).toBe(true);
      expect(tree.truncated).toBe(false);

      const md = getWorkspaceFilePreview(repo, "notes.md");
      expect(md.kind).toBe("markdown");
      expect(md.language).toBe("markdown");
      expect(md.text).toContain("# Hello");
      expect(md.truncated).toBe(false);

      const code = getWorkspaceFilePreview(repo, "src/app.ts");
      expect(code.kind).toBe("code");
      expect(code.language).toBe("typescript");
      expect(code.text).toContain("export const x");

      const image = getWorkspaceFilePreview(repo, "image.png");
      expect(image.kind).toBe("image");
      expect(image.text).toBeUndefined();

      const binary = getWorkspaceFilePreview(repo, "data.bin");
      expect(binary.kind).toBe("binary");

      const big = getWorkspaceFilePreview(repo, "big.txt");
      expect(big.kind).toBe("text");
      expect(big.truncated).toBe(true);
      expect(big.text?.length).toBe(300_000);

      expect(getWorkspaceRawFile(repo, "image.png").mime).toBe("image/png");
      expect(() => getWorkspaceFilePreview(repo, "../outside.txt")).toThrow(/작업 폴더 밖/);
      expect(() => getWorkspaceFilePreview(repo, "missing.md")).toThrow(/파일을 찾을 수 없습니다/);

      const treeRes = await treeRoute.GET(
        new Request(`http://localhost/api/workspace/tree?dir=${encodeURIComponent(repo)}`),
      );
      expect(treeRes.status).toBe(200);
      const treeJson = (await treeRes.json()) as { dir: string; files: { path: string }[] };
      expect(treeJson.dir).toBe(repo);
      expect(treeJson.files.some((f) => f.path === "notes.md")).toBe(true);

      const fileRes = await fileRoute.GET(
        new Request(
          `http://localhost/api/workspace/file?dir=${encodeURIComponent(repo)}&path=${encodeURIComponent("src/app.ts")}`,
        ),
      );
      expect(fileRes.status).toBe(200);
      const fileJson = (await fileRes.json()) as { kind: string; text: string };
      expect(fileJson.kind).toBe("code");
      expect(fileJson.text).toContain("export const x");

      const rawRes = await fileRoute.GET(
        new Request(
          `http://localhost/api/workspace/file?dir=${encodeURIComponent(repo)}&path=image.png&raw=1&download=1`,
        ),
      );
      expect(rawRes.status).toBe(200);
      expect(rawRes.headers.get("content-type")).toBe("image/png");
      expect(rawRes.headers.get("content-disposition")).toContain("attachment");
      expect(Buffer.from(await rawRes.arrayBuffer())).toEqual(png);

      const badRes = await fileRoute.GET(
        new Request(
          `http://localhost/api/workspace/file?dir=${encodeURIComponent(repo)}&path=../outside.txt`,
        ),
      );
      expect(badRes.status).toBe(400);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("extracts workspace file paths from tool traces", async () => {
    const { toolFilePath, writtenFilePath, normalizeFilePath } = await import("@/lib/file-refs");
    expect(normalizeFilePath("./notes.md")).toBe("notes.md");
    expect(normalizeFilePath("/api/uploads/a.png")).toBeNull();
    const writeTool = {
      name: "write_file",
      args: JSON.stringify({ path: "notes.md", content: "hi" }),
      result: "파일에 저장했습니다: notes.md (2 bytes)",
    };
    expect(writtenFilePath(writeTool)).toBe("notes.md");
    expect(toolFilePath(writeTool)).toBe("notes.md");
    expect(
      writtenFilePath({ name: "write_file", args: "{}", result: "사용자가 도구 실행을 승인하지 않았습니다." }),
    ).toBeNull();
    expect(
      writtenFilePath({
        name: "Write",
        args: JSON.stringify({ file_path: "src/new.ts", content: "x" }),
        result: "ok",
      }),
    ).toBe("src/new.ts");
    expect(
      toolFilePath({ name: "read_file", args: JSON.stringify({ path: "README.md" }), result: "# readme" }),
    ).toBe("README.md");
  });
});

describe("enhanced tools and attachments", () => {
  it("writes files, runs commands inside root and blocks path escape", async () => {
    const { runTool } = await import("@/lib/tools");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-toolroot-"));
    try {
      const write = await runTool("write_file", { path: "sub/out.txt", content: "안녕\n" }, root);
      expect(write.result).toContain("저장");
      expect(fs.readFileSync(path.join(root, "sub", "out.txt"), "utf8")).toBe("안녕\n");
      const read = await runTool("read_file", { path: "sub/out.txt" }, root);
      expect(read.result).toBe("안녕\n");
      const cmd = await runTool("run_command", { command: "printf tool-command-ok" }, root);
      expect(cmd.result).toContain("tool-command-ok");
      const escape = await runTool("write_file", { path: "../evil.txt", content: "x" }, root);
      expect(escape.result).toContain("밖");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("extracts text from xlsx workbooks", async () => {
    const { extractText, isSupportedTextFile } = await import("@/lib/extract");
    const buf = await makeXlsxBuffer();
    expect(isSupportedTextFile("a.xlsx")).toBe(true);
    const text = await extractText("report.xlsx", buf);
    expect(text).toContain("이름");
    expect(text).toContain("사과 & 배");
    expect(text).toContain("42");
    expect(text).toContain("직접입력");
    expect(text).toContain("TRUE");
  });

  it("saves shared drafts through the share target and deletes them after reading", async () => {
    const shareRoute = await import("@/app/api/share-target/route");
    const form = new FormData();
    form.append("title", "공유 제목");
    form.append("text", "공유 본문");
    form.append("url", "https://example.com/article");
    const post = await shareRoute.POST(new Request("http://localhost/api/share-target", { method: "POST", body: form }));
    expect(post.status).toBe(303);
    const location = post.headers.get("location") ?? "";
    const token = new URL(location, "http://localhost").searchParams.get("share");
    expect(token).toBeTruthy();
    const get = await shareRoute.GET(new Request(`http://localhost/api/share-target?token=${encodeURIComponent(token!)}`));
    expect(get.status).toBe(200);
    const payload = (await get.json()) as { title: string; text: string; url: string };
    expect(payload.title).toBe("공유 제목");
    expect(payload.text).toBe("공유 본문");
    expect(payload.url).toBe("https://example.com/article");
    const again = await shareRoute.GET(new Request(`http://localhost/api/share-target?token=${encodeURIComponent(token!)}`));
    expect(again.status).toBe(404);
  });
});

describe("approvals, tool logs and server settings", () => {
  it("merges settings and gates destructive tools behind approval", async () => {
    const { getServerSettings, setServerSettings } = await import("@/lib/server-settings");
    const { createApproval, decideApproval, gateToolExecution, listApprovals } = await import("@/lib/approvals");
    const { clearToolLogs, listToolLogs, logToolRun } = await import("@/lib/tool-logs");
    const initial = getServerSettings();
    expect(initial.routing.enabled).toBe(true);
    const updated = setServerSettings({
      safetyMode: true,
      routing: { localModel: "tiny-local", fallbackModels: ["a", "b"] },
      notify: { longTaskSeconds: 5 },
    });
    expect(updated.safetyMode).toBe(true);
    expect(updated.routing.preferredModel).toBe(initial.routing.preferredModel);
    expect(updated.routing.localModel).toBe("tiny-local");
    expect(updated.routing.fallbackModels).toEqual(["a", "b"]);
    expect(updated.notify.longTaskSeconds).toBe(5);

    // read-only tool never requires approval
    const readOnly = await gateToolExecution({ toolName: "read_file", args: { path: "a" } });
    expect(readOnly.approved).toBe(true);
    expect(readOnly.approvalId).toBeNull();

    const pendingPromise = gateToolExecution({ toolName: "write_file", args: { path: "a.txt", content: "x" } });
    const pending = await waitFor(() => listApprovals({ status: "pending" }), (list) => list.length > 0);
    const approval = pending[0];
    expect(approval.toolName).toBe("write_file");
    decideApproval(approval.id, "approved");
    const approved = await pendingPromise;
    expect(approved.approved).toBe(true);

    const rejectPromise = gateToolExecution({ toolName: "run_command", args: { command: "ls" } });
    const pending2 = await waitFor(
      () => listApprovals({ status: "pending" }),
      (list) => list.some((a) => a.toolName === "run_command"),
    );
    const cmdApproval = pending2.find((a) => a.toolName === "run_command")!;
    decideApproval(cmdApproval.id, "rejected");
    expect((await rejectPromise).approved).toBe(false);

    const manual = createApproval({ toolName: "edit_image", args: { image: "x" } });
    expect(manual.status).toBe("pending");
    decideApproval(manual.id, "rejected");
    clearToolLogs();
    logToolRun({ toolName: "write_file", args: "{}", result: "ok", approved: true });
    logToolRun({ toolName: "run_command", args: "{}", result: "rejected", approved: false });
    const logs = listToolLogs({ limit: 10 });
    expect(logs.length).toBe(2);
    expect(logs[0].approved).toBe(false);
    clearToolLogs();
    expect(listToolLogs().length).toBe(0);
    setServerSettings({ safetyMode: false });
  });
});

describe("memory and semantic search", () => {
  it("stores scoped memories and injects only matching scopes", async () => {
    const { db, schema } = await import("@/lib/db");
    const { addMemory, buildMemoriesPrompt, deleteMemory, listMemories } = await import("@/lib/memory");
    const sessionId = randomUUID();
    const otherSession = randomUUID();
    const now = new Date();
    for (const id of [sessionId, otherSession]) {
      db.insert(schema.sessions)
        .values({ id, title: "t", model: "m", system: "", temperature: 0.7, workingDir: null, createdAt: now, updatedAt: now })
        .run();
    }
    const globalMem = addMemory({ scope: "global", content: "항상 한국어로 답해" });
    const sessionMem = addMemory({ scope: "session", scopeKey: sessionId, content: "이 대화는 고양이 주제" });
    addMemory({ scope: "project", scopeKey: "/tmp/proj", content: "프로젝트 규칙" });
    addMemory({ scope: "project", scopeKey: "/tmp/other", content: "다른 프로젝트 규칙" });
    const list = listMemories();
    expect(list.length).toBeGreaterThanOrEqual(4);

    const prompt = buildMemoriesPrompt({ sessionId, workingDir: "/tmp/proj" });
    expect(prompt).toContain("항상 한국어로 답해");
    expect(prompt).toContain("이 대화는 고양이 주제");
    expect(prompt).toContain("프로젝트 규칙");
    expect(prompt).not.toContain("다른 프로젝트 규칙");

    const otherPrompt = buildMemoriesPrompt({ sessionId: otherSession, workingDir: "/tmp/none" });
    expect(otherPrompt).toContain("항상 한국어로 답해");
    expect(otherPrompt).not.toContain("이 대화는 고양이 주제");

    expect(deleteMemory(globalMem.id)).toBe(true);
    expect(deleteMemory(globalMem.id)).toBe(false);
    deleteMemory(sessionMem.id);
  });

  it("indexes message embeddings and finds semantically similar conversations", async () => {
    const { db, schema } = await import("@/lib/db");
    const { indexMessageEmbeddings, memoryStatus, searchMessagesSemantic } = await import("@/lib/memory");
    const catSession = randomUUID();
    const dogSession = randomUUID();
    const now = new Date();
    for (const [id, title] of [
      [catSession, "고양이"],
      [dogSession, "강아지"],
    ] as const) {
      db.insert(schema.sessions)
        .values({ id, title, model: "m", system: "", temperature: 0.7, workingDir: null, createdAt: now, updatedAt: now })
        .run();
    }
    db.insert(schema.messages).values({ sessionId: catSession, role: "user", content: "고양이가 밥을 먹어요", createdAt: now }).run();
    db.insert(schema.messages).values({ sessionId: catSession, role: "assistant", content: "귀여운 cat 이야기", createdAt: now }).run();
    db.insert(schema.messages).values({ sessionId: dogSession, role: "user", content: "강아지 산책 가자", createdAt: now }).run();

    const stats = await indexMessageEmbeddings();
    expect(stats.error).toBeUndefined();
    expect(stats.embeddedMessages).toBe(stats.totalMessages);
    expect(memoryStatus().model).toBe("test-embed");

    const hits = await searchMessagesSemantic("고양이 cat", 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].sessionId).toBe(catSession);
    expect(hits[0].score).toBeGreaterThan(0.9);
  });
});

describe("web push crypto", () => {
  it("encrypts payloads that the browser can decrypt (RFC 8291 aes128gcm)", async () => {
    const crypto = await import("node:crypto");
    const { encryptPushPayload, getVapidPublicKey, listPushSubscriptions, subscribePush, unsubscribePush } = await import(
      "@/lib/webpush"
    );
    const ua = crypto.createECDH("prime256v1");
    ua.generateKeys();
    const uaPublic = ua.getPublicKey();
    const auth = crypto.randomBytes(16);
    const payload = JSON.stringify({ title: "테스트", body: "안녕" });
    const encrypted = encryptPushPayload(payload, uaPublic.toString("base64url"), auth.toString("base64url"));
    expect(encrypted.body.subarray(0, 16).equals(encrypted.salt)).toBe(true);
    expect(encrypted.body.readUInt32BE(16)).toBe(4096);
    expect(encrypted.body[20]).toBe(65);
    const serverPub = encrypted.body.subarray(21, 86);
    expect(serverPub.equals(encrypted.serverPublicKey)).toBe(true);

    const shared = ua.computeSecret(serverPub);
    const authInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, serverPub]);
    const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, auth, authInfo, 32));
    const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, encrypted.salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, encrypted.salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    expect(cek.equals(encrypted.cek)).toBe(true);
    expect(nonce.equals(encrypted.nonce)).toBe(true);

    const record = encrypted.body.subarray(86);
    const ciphertext = record.subarray(0, record.length - 16);
    const tag = record.subarray(record.length - 16);
    const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    expect(decrypted[decrypted.length - 1]).toBe(2);
    expect(decrypted.subarray(0, decrypted.length - 1).toString("utf8")).toBe(payload);

    const vapid = getVapidPublicKey();
    expect(Buffer.from(vapid, "base64url").length).toBe(65);

    const endpoint = "https://push.example.com/sub/abc";
    await subscribePush({
      endpoint,
      keys: { p256dh: uaPublic.toString("base64url"), auth: auth.toString("base64url") },
    });
    expect(listPushSubscriptions().some((s) => s.endpoint === endpoint)).toBe(true);
    expect(unsubscribePush(endpoint)).toBe(true);
    expect(unsubscribePush(endpoint)).toBe(false);
  });
});

describe("backup and restore", () => {
  it("creates a tar.gz backup and restores DB + uploads + a pre-restore backup", async () => {
    const { db, schema } = await import("@/lib/db");
    const { createBackup, listBackups, restoreBackup } = await import("@/lib/backup");
    fs.writeFileSync(path.join(uploadsDir, "keep.txt"), "original upload");

    const now = new Date();
    const sessionId = randomUUID();
    db.insert(schema.sessions)
      .values({ id: sessionId, title: "백업 전", model: "m", system: "", temperature: 0.7, workingDir: null, createdAt: now, updatedAt: now })
      .run();
    db.insert(schema.messages).values({ sessionId, role: "user", content: "백업 메시지", createdAt: now }).run();
    const sessionsBefore = db.select().from(schema.sessions).all().length;
    const messagesBefore = db.select().from(schema.messages).all().length;

    const backup = await createBackup({ enforceRetention: false });
    expect(fs.existsSync(path.join(backupDir, backup.name))).toBe(true);

    // mutate live state
    const extraId = randomUUID();
    db.insert(schema.sessions)
      .values({ id: extraId, title: "백업 후 추가", model: "m", system: "", temperature: 0.7, workingDir: null, createdAt: now, updatedAt: now })
      .run();
    db.update(schema.messages).set({ content: "변경됨" }).where((await import("drizzle-orm")).eq(schema.messages.sessionId, sessionId)).run();
    fs.writeFileSync(path.join(uploadsDir, "keep.txt"), "mutated");
    fs.writeFileSync(path.join(uploadsDir, "extra.txt"), "extra");

    const restored = await restoreBackup(backup.name);
    expect(restored.restored).toBe(backup.name);
    expect(restored.preBackup).toContain("pre-restore");
    expect(listBackups().some((b) => b.name === restored.preBackup)).toBe(true);
    const sessionsAfter = db.select().from(schema.sessions).all();
    const messagesAfter = db.select().from(schema.messages).all();
    expect(sessionsAfter.length).toBe(sessionsBefore);
    expect(messagesAfter.length).toBe(messagesBefore);
    expect(sessionsAfter.some((s) => s.id === extraId)).toBe(false);
    expect(messagesAfter.find((m) => m.sessionId === sessionId)?.content).toBe("백업 메시지");
    expect(fs.readFileSync(path.join(uploadsDir, "keep.txt"), "utf8")).toBe("original upload");
    expect(fs.existsSync(path.join(uploadsDir, "extra.txt"))).toBe(false);
  });
});

describe("safe mode tool approval in chat", () => {
  it("waits for approval before running write_file and logs the tool", async () => {
    const { db, schema } = await import("@/lib/db");
    const { setServerSettings } = await import("@/lib/server-settings");
    const { decideApproval, listApprovals } = await import("@/lib/approvals");
    const chatRoute = await import("@/app/api/chat/route");
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-approved-"));
    let step = 0;
    const bodies: { model?: string; messages?: { role?: string; content?: string }[] }[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as (typeof bodies)[number];
        bodies.push(body);
        step += 1;
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        let frames: Record<string, unknown>[];
        if (step === 1) {
          frames = [
            {
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: "call_1",
                        type: "function",
                        function: { name: "write_file", arguments: JSON.stringify({ path: "approved.txt", content: "approved!" }) },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            },
            { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
          ];
        } else {
          frames = [
            { choices: [{ index: 0, delta: { content: "파일 작성 완료" }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 2, completion_tokens: 2 } },
          ];
        }
        for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    try {
      setServerSettings({ safetyMode: true });
      const res = await chatRoute.POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "safety-model",
            baseUrl,
            workingDir: workDir,
            messages: [{ role: "user", content: "파일 써줘" }],
          }),
        }),
      );
      const textPromise = res.text();
      const pending = await waitFor(
        () => listApprovals({ status: "pending" }),
        (list) => list.some((a) => a.toolName === "write_file"),
      );
      const approval = pending.find((a) => a.toolName === "write_file")!;
      expect(approval.args).toContain("approved.txt");
      expect(fs.existsSync(path.join(workDir, "approved.txt"))).toBe(false);
      decideApproval(approval.id, "approved");
      const text = await textPromise;
      expect(text).toContain("파일 작성 완료");
      expect(fs.readFileSync(path.join(workDir, "approved.txt"), "utf8")).toBe("approved!");
      expect(step).toBe(2);
      const systemText = JSON.stringify(bodies[0]);
      expect(systemText).toContain("작업 폴더");
      expect(systemText).toContain(workDir);
      const logs = db.select().from(schema.toolLogs).all();
      expect(logs.some((l) => l.toolName === "write_file" && l.approved && l.sessionId)).toBe(true);
    } finally {
      server.close();
      setServerSettings({ safetyMode: false });
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});

describe("chat auto routing, fallback and usage", () => {
  it("routes auto to local for simple prompts and falls back before first output", async () => {
    const { setServerSettings } = await import("@/lib/server-settings");
    const { db, schema } = await import("@/lib/db");
    const chatRoute = await import("@/app/api/chat/route");
    let mode: "simple" | "fallback" = "simple";
    const calls: string[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as { model?: string; stream?: boolean };
        const model = body.model ?? "";
        calls.push(model);
        if (mode === "fallback" && model === "model-a") {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "model-a down" } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const frames = [
          { choices: [{ index: 0, delta: { content: `답변:${model}` }, finish_reason: null }] },
          { choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2 } },
        ];
        for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    try {
      setServerSettings({
        routing: {
          enabled: true,
          preferredModel: "model-a",
          localModel: "model-b",
          fallbackModels: ["model-a", "model-b"],
        },
      });
      const simple = await chatRoute.POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "auto",
            baseUrl,
            messages: [{ role: "user", content: "안녕" }],
          }),
        }),
      );
      const text = await simple.text();
      const events = text
        .split("\n\n")
        .map((block) => block.split("\n").find((l) => l.startsWith("data: ")))
        .filter(Boolean)
        .map((line) => JSON.parse(line!.slice(6)) as Record<string, unknown>);
      expect(calls[0]).toBe("model-b");
      expect(events.some((e) => e.type === "route" && e.model === "model-b")).toBe(true);
      expect(events.some((e) => e.type === "done" && e.model === "model-b")).toBe(true);

      calls.length = 0;
      mode = "fallback";
      const fallback = await chatRoute.POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "model-a",
            baseUrl,
            messages: [{ role: "user", content: "테스트" }],
          }),
        }),
      );
      const fbText = await fallback.text();
      const fbEvents = fbText
        .split("\n\n")
        .map((block) => block.split("\n").find((l) => l.startsWith("data: ")))
        .filter(Boolean)
        .map((line) => JSON.parse(line!.slice(6)) as Record<string, unknown>);
      expect(calls[0]).toBe("model-a");
      expect(calls[calls.length - 1]).toBe("model-b");
      expect(calls.slice(1, -1).every((c) => c === "model-a")).toBe(true);
      expect(fbEvents.some((e) => e.type === "route" && e.model === "model-b" && e.fallback === true)).toBe(true);
      const done = fbEvents.find((e) => e.type === "done" && e.model === "model-b");
      expect(done).toBeTruthy();
      expect(String(done?.content)).toContain("답변:model-b");
      expect(fbEvents.some((e) => e.type === "error" && String(e.error).includes("model-a"))).toBe(false);

      const usageRows = db.select().from(schema.usageEvents).all();
      const failedA = usageRows.filter((r) => r.model === "model-a");
      const successB = usageRows.filter((r) => r.model === "model-b");
      expect(failedA.length).toBeGreaterThanOrEqual(1);
      expect(failedA[0].error).toBeTruthy();
      expect(successB.length).toBeGreaterThanOrEqual(1);
      expect(successB[0].error).toBeNull();
      expect(successB[0].promptTokens).toBe(3);
    } finally {
      server.close();
      setServerSettings({ routing: { enabled: true, preferredModel: "claude-sonnet", localModel: "qwen3-vl:8b", fallbackModels: ["claude-sonnet", "codex-gpt-6-luna", "qwen3-vl:8b"] } });
    }
  });
});
