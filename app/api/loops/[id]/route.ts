import { rememberAppOrigin } from "@/lib/app-origin";
import {
  deleteLoop,
  toLoopInfo,
  updateLoop,
  type UpdateLoopInput,
} from "@/lib/loops";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  rememberAppOrigin(request);
  const { id } = await params;
  let body: Partial<UpdateLoopInput>;
  try {
    body = (await request.json()) as Partial<UpdateLoopInput>;
  } catch {
    return Response.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }
  try {
    const row = updateLoop(id, {
      name: typeof body.name === "string" ? body.name : undefined,
      prompt: typeof body.prompt === "string" ? body.prompt : undefined,
      scheduleKind: typeof body.scheduleKind === "string" ? body.scheduleKind : undefined,
      scheduleValue: typeof body.scheduleValue === "string" ? body.scheduleValue : undefined,
      model: typeof body.model === "string" ? body.model : undefined,
      config: body.config,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });
    if (!row) return Response.json({ error: "루프를 찾을 수 없습니다." }, { status: 404 });
    return Response.json({ loop: toLoopInfo(row) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "루프를 수정하지 못했습니다." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request, { params }: Params) {
  rememberAppOrigin(request);
  const { id } = await params;
  if (!deleteLoop(id)) return Response.json({ error: "루프를 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ ok: true });
}
