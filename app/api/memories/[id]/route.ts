import { deleteMemory, listMemories, memoryStatus } from "@/lib/memory";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const removed = deleteMemory(id);
  if (!removed) return Response.json({ error: "메모리를 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ ok: true, memories: listMemories(), status: memoryStatus() });
}
