import { connection } from "next/server";
import { addMemory, listMemories, memoryStatus } from "@/lib/memory";

export async function GET() {
  await connection();
  return Response.json({ memories: listMemories(), status: memoryStatus() });
}

export async function POST(request: Request) {
  let body: { scope?: unknown; scopeKey?: unknown; content?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  try {
    const memory = addMemory(body);
    return Response.json({ memory, memories: listMemories(), status: memoryStatus() }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "메모리를 저장하지 못했습니다." },
      { status: 400 },
    );
  }
}
