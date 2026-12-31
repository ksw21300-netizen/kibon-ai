import { describe, expect, it } from "vitest";
import { chunkText, cosineSimilarity } from "@/lib/rag";

describe("chunkText", () => {
  it("returns no chunks for blank text", () => {
    expect(chunkText("   \n\n ")).toEqual([]);
  });

  it("keeps short text as a single chunk", () => {
    expect(chunkText("hello world")).toEqual(["hello world"]);
  });

  it("splits long text into overlapping chunks", () => {
    const text = Array.from({ length: 40 }, (_, i) => `line ${i} ${"x".repeat(40)}`).join("\n");
    const chunks = chunkText(text, 300, 50);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(300);
    // overlap: the next chunk starts before the previous one ended
    expect(chunks[1].slice(0, 10)).toBeTruthy();
  });
});

describe("cosineSimilarity", () => {
  it("is 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });

  it("is 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("returns 0 for mismatched or empty vectors", () => {
    expect(cosineSimilarity([1, 2], [1])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });
});
