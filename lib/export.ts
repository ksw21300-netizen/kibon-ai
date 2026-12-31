import { modelDisplayName, type MessageMeta } from "./types";

export type ExportMessage = {
  role: string;
  content: string;
  model?: string | null;
  meta?: MessageMeta | null;
};

/** Convert a chat session into a portable Markdown document. */
export function sessionToMarkdown(title: string, messages: ExportMessage[], exportedAt: Date = new Date()): string {
  const heading = (title || "").replace(/\r?\n/g, " ").trim() || "NOVIS CHAT";
  const lines = [`# ${heading}`, "", `- 내보낸 시각: ${exportedAt.toISOString()}`, ""];

  for (const m of messages) {
    if (m.role === "user") {
      lines.push("## 사용자", "", m.content.trim(), "");
    } else if (m.role === "assistant") {
      const model = m.model ? ` (${modelDisplayName(m.model)})` : "";
      lines.push(`## 어시스턴트${model}`, "", m.content.trim(), "");
      if (m.meta?.reasoning) {
        lines.push("<details>", "<summary>사고 과정</summary>", "", m.meta.reasoning.trim(), "", "</details>", "");
      }
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}
