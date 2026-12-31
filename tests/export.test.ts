import { describe, expect, it } from "vitest";
import { sessionToMarkdown } from "@/lib/export";

describe("sessionToMarkdown", () => {
  const exportedAt = new Date("2026-02-03T04:05:06.000Z");

  it("exports user and assistant turns with model and timestamp", () => {
    const md = sessionToMarkdown(
      "사진 보정 대화",
      [
        { role: "user", content: "안녕하세요" },
        { role: "assistant", content: "안녕하세요! 무엇을 도와드릴까요?", model: "qwen3-vl:8b" },
      ],
      exportedAt,
    );
    expect(md).toContain("# 사진 보정 대화");
    expect(md).toContain("- 내보낸 시각: 2026-02-03T04:05:06.000Z");
    expect(md).toContain("## 사용자\n\n안녕하세요");
    expect(md).toContain("## 어시스턴트 (qwen3-vl:8b)\n\n안녕하세요! 무엇을 도와드릴까요?");
    expect(md.endsWith("\n")).toBe(true);
  });

  it("includes saved reasoning in a collapsible block", () => {
    const md = sessionToMarkdown(
      "추론",
      [{ role: "assistant", content: "답", model: "m", meta: { reasoning: "첫째, 생각한다." } }],
      exportedAt,
    );
    expect(md).toContain("<summary>사고 과정</summary>");
    expect(md).toContain("첫째, 생각한다.");
  });

  it("falls back to a default title and skips empty unknown roles", () => {
    const md = sessionToMarkdown("   ", [{ role: "system", content: "hidden" }], exportedAt);
    expect(md.startsWith("# Kibon Chat")).toBe(true);
    expect(md).not.toContain("hidden");
  });
});
