import { connection } from "next/server";
import { indexKnowledge, knowledgeStatus } from "@/lib/rag";
import { DEFAULT_BASE_URL, DEFAULT_EMBEDDING_MODEL } from "@/lib/types";

export async function GET() {
  await connection();
  return Response.json(knowledgeStatus());
}

/** Re-index the knowledge/ folder with embeddings. */
export async function POST(request: Request) {
  let body: { baseUrl?: string; apiKey?: string; embeddingModel?: string } = {};
  try {
    body = await request.json();
  } catch {
    // ignore
  }
  const baseUrl = String(body.baseUrl || DEFAULT_BASE_URL);
  const apiKey = String(body.apiKey || "ollama");
  const model = String(body.embeddingModel || DEFAULT_EMBEDDING_MODEL).trim() || DEFAULT_EMBEDDING_MODEL;

  try {
    const status = await indexKnowledge({ baseUrl, apiKey, model });
    return Response.json(status);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "색인에 실패했습니다." },
      { status: 400 },
    );
  }
}
