import { describe, expect, it } from "vitest";
import { estimateTokens, trimHistory } from "@/lib/context";

describe("estimateTokens", () => {
  it("returns 0 for empty text", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("grows with text length", () => {
    expect(estimateTokens("a".repeat(300))).toBe(100);
  });
});

describe("trimHistory", () => {
  const msg = (content: string, role = "user") => ({ role, content });

  it("keeps everything when it fits", () => {
    const messages = [msg("hi"), msg("hello", "assistant")];
    const result = trimHistory(messages, 1000);
    expect(result.messages).toHaveLength(2);
    expect(result.trimmed).toBe(0);
  });

  it("drops the oldest messages first", () => {
    const messages = [
      msg("a".repeat(300)), // ~100 tokens
      msg("b".repeat(300)),
      msg("c".repeat(300)),
    ];
    const result = trimHistory(messages, 250);
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0].content.startsWith("b")).toBe(true);
    expect(result.trimmed).toBe(1);
  });

  it("always keeps the last message even when over budget", () => {
    const result = trimHistory([msg("x".repeat(3000))], 10);
    expect(result.messages).toHaveLength(1);
    expect(result.trimmed).toBe(0);
  });

  it("does not trim when maxTokens is 0", () => {
    const messages = [msg("a".repeat(300)), msg("b".repeat(300))];
    const result = trimHistory(messages, 0);
    expect(result.messages).toHaveLength(2);
  });
});
