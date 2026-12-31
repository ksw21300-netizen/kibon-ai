import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { embedTexts } from "@/lib/rag";

type Recorded = { url: string; auth: string | undefined; body: { model: string; input: string[] } };

let server: http.Server;
let baseUrl = "";
let requests: Recorded[] = [];
let respond: (body: { model: string; input: string[] }, res: http.ServerResponse) => void;

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Recorded["body"];
    requests.push({ url: req.url ?? "", auth: req.headers.authorization, body });
    respond(body, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  requests = [];
  respond = (body, res) => {
    const data = body.input
      .map((text, index) => ({ index, embedding: [text.length, index] }))
      .reverse();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data }));
  };
});

describe("embedTexts (OpenAI-compatible embeddings)", () => {
  it("batches inputs (max 10) and restores index order", async () => {
    const inputs = Array.from({ length: 12 }, (_, i) => `chunk-${i}`);
    const vectors = await embedTexts(baseUrl, "sk-test", "text-embedding-v3", inputs);
    expect(requests.length).toBe(2);
    expect(requests[0].url).toBe("/v1/embeddings");
    expect(requests[0].auth).toBe("Bearer sk-test");
    expect(requests[0].body.model).toBe("text-embedding-v3");
    expect(requests[0].body.input.length).toBe(10);
    expect(requests[1].body.input).toEqual(["chunk-10", "chunk-11"]);
    expect(vectors.length).toBe(12);
    expect(vectors[0]).toEqual([7, 0]);
    expect(vectors[11]).toEqual([8, 1]);
  });

  it("returns friendly 404 and 401 errors", async () => {
    respond = (_body, res) => {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "model not found" } }));
    };
    await expect(embedTexts(baseUrl, "k", "nomic-embed-text", ["a"])).rejects.toThrow(/ollama pull nomic-embed-text/);

    respond = (_body, res) => {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid api key" } }));
    };
    await expect(embedTexts(baseUrl, "bad", "text-embedding-v3", ["a"])).rejects.toThrow(/API 키/);
  });

  it("rejects malformed responses", async () => {
    respond = (_body, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [] }));
    };
    await expect(embedTexts(baseUrl, "k", "m", ["a", "b"])).rejects.toThrow(/응답 형식/);
  });
});
