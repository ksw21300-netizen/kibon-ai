import { asc, eq } from "drizzle-orm";
import OpenAI from "openai";
import { claudeComplete, friendlyClaudeError } from "@/lib/claude";
import { codexComplete, friendlyCodexError } from "@/lib/codex";
import { friendlyHermesError } from "@/lib/hermes";
import { db, schema } from "@/lib/db";
import { toSessionInfo } from "@/lib/serialize";
import { AUTO_MODEL_ID, DEFAULT_BASE_URL, isClaudeSubscriptionModel, isCodexSubscriptionModel, isHermesModel } from "@/lib/types";

const TITLE_SYSTEM =
  "대화 내용을 요약해 한국어 제목을 만들어라. 20자 이내, 따옴표·마침표 없이 제목만 한 줄로 답하라.";

type Params = { params: Promise<{ id: string }> };

/** Ask the model for a short conversation title after the first exchange. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get();
  if (!session) return Response.json({ error: "대화를 찾을 수 없습니다." }, { status: 404 });

  let body: { baseUrl?: string; apiKey?: string; model?: string } = {};
  try {
    body = await request.json();
  } catch {
    // ignore
  }

  const model = String(body.model || session.model || "").trim();
  if (!model) return Response.json({ error: "모델이 없습니다." }, { status: 400 });

  const rows = db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.sessionId, id))
    .orderBy(asc(schema.messages.id))
    .limit(2)
    .all();
  if (rows.length === 0) return Response.json({ error: "대화 내용이 없습니다." }, { status: 400 });

  const excerpt = rows
    .map((m) => `${m.role === "user" ? "사용자" : "어시스턴트"}: ${m.content.slice(0, 600)}`)
    .join("\n")
    .slice(0, 1400);

  try {
    let rawTitle = "";
    if (isHermesModel(model) || model === AUTO_MODEL_ID) {
      // Avoid spawning an extra Hermes session just for the title; derive it locally.
      const userText = rows.find((m) => m.role === "user")?.content ?? excerpt;
      rawTitle = userText
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[#>*_`~]+/g, " ")
        .trim();
      if (!rawTitle) rawTitle = "새 대화";
    } else if (isClaudeSubscriptionModel(model)) {
      rawTitle = await claudeComplete({
        model: "claude-haiku",
        system: TITLE_SYSTEM,
        prompt: excerpt,
        timeoutMs: 45000,
      });
    } else if (isCodexSubscriptionModel(model)) {
      rawTitle = await codexComplete({
        model,
        system: TITLE_SYSTEM,
        prompt: excerpt,
        timeoutMs: 45000,
      });
    } else {
      const client = new OpenAI({
        baseURL: String(body.baseUrl || DEFAULT_BASE_URL),
        apiKey: String(body.apiKey || "ollama"),
        maxRetries: 1,
        timeout: 45000,
      });
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: TITLE_SYSTEM },
          { role: "user", content: excerpt },
        ],
        temperature: 0.2,
        max_tokens: 300,
      });
      rawTitle = res.choices?.[0]?.message?.content ?? "";
    }
    const title = cleanTitle(rawTitle);
    if (!title) return Response.json({ error: "제목을 만들지 못했습니다." }, { status: 502 });

    db.update(schema.sessions)
      .set({ title, updatedAt: new Date() })
      .where(eq(schema.sessions.id, id))
      .run();
    const updated = db.select().from(schema.sessions).where(eq(schema.sessions.id, id)).get()!;
    return Response.json({ session: toSessionInfo(updated) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json(
      {
        error: isClaudeSubscriptionModel(model)
          ? friendlyClaudeError(message)
          : isCodexSubscriptionModel(model)
            ? friendlyCodexError(message)
            : isHermesModel(model)
              ? friendlyHermesError(message)
              : message,
      },
      { status: 502 },
    );
  }
}

function cleanTitle(raw: string): string {
  const firstLine = raw.trim().split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return firstLine
    .replace(/^["'“”‘’제목:\s]+/, "")
    .replace(/["'“”‘’.。]+$/, "")
    .replace(/\s+/g, " ")
    .slice(0, 40)
    .trim();
}
