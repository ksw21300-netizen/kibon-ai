import { rememberAppOrigin } from "@/lib/app-origin";
import {
  LoopBusyError,
  LoopNotFoundError,
  executeLoop,
  toLoopInfo,
  toLoopRunInfo,
} from "@/lib/loops";

type Params = { params: Promise<{ id: string }> };

/** Run one loop immediately (does not change its scheduled next run). */
export async function POST(request: Request, { params }: Params) {
  const origin = rememberAppOrigin(request);
  const { id } = await params;
  try {
    const result = await executeLoop(id, { origin, manual: true });
    return Response.json({
      loop: toLoopInfo(result.loop),
      run: toLoopRunInfo(result.run),
      sessionId: result.sessionId,
    });
  } catch (error) {
    if (error instanceof LoopBusyError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof LoopNotFoundError) {
      return Response.json({ error: error.message }, { status: 404 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "루프 실행에 실패했습니다." },
      { status: 500 },
    );
  }
}
