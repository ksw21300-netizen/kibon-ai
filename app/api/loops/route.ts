import { rememberAppOrigin } from "@/lib/app-origin";
import {
  createLoop,
  listLoopsWithRuns,
  toLoopInfo,
  type CreateLoopInput,
} from "@/lib/loops";

export async function GET(request: Request) {
  rememberAppOrigin(request);
  return Response.json(listLoopsWithRuns());
}

export async function POST(request: Request) {
  rememberAppOrigin(request);
  let body: Partial<CreateLoopInput>;
  try {
    body = (await request.json()) as Partial<CreateLoopInput>;
  } catch {
    return Response.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }
  try {
    const row = createLoop({
      name: typeof body.name === "string" ? body.name : undefined,
      prompt: String(body.prompt ?? ""),
      scheduleKind: String(body.scheduleKind ?? ""),
      scheduleValue: String(body.scheduleValue ?? ""),
      model: String(body.model ?? ""),
      config: body.config,
      enabled: body.enabled !== false,
    });
    return Response.json({ loop: toLoopInfo(row) }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "루프를 만들지 못했습니다." },
      { status: 400 },
    );
  }
}
