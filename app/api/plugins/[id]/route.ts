import { rememberAppOrigin } from "@/lib/app-origin";
import { deletePlugin, getPluginRow, toPluginInfo, updatePlugin } from "@/lib/plugins";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  rememberAppOrigin(request);
  const { id } = await params;
  if (!getPluginRow(id)) return Response.json({ error: "플러그인을 찾을 수 없습니다." }, { status: 404 });
  let body: {
    name?: unknown;
    command?: unknown;
    args?: unknown;
    env?: unknown;
    enabled?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }
  try {
    const row = updatePlugin(id, {
      name: typeof body.name === "string" ? body.name : undefined,
      command: typeof body.command === "string" ? body.command : undefined,
      args:
        typeof body.args === "string" || Array.isArray(body.args)
          ? (body.args as string | string[])
          : undefined,
      env:
        typeof body.env === "string" || (body.env && typeof body.env === "object")
          ? (body.env as string | Record<string, string>)
          : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });
    if (!row) return Response.json({ error: "플러그인을 찾을 수 없습니다." }, { status: 404 });
    return Response.json({ plugin: toPluginInfo(row) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "플러그인을 수정하지 못했습니다." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request, { params }: Params) {
  rememberAppOrigin(request);
  const { id } = await params;
  const ok = deletePlugin(id);
  if (!ok) return Response.json({ error: "플러그인을 찾을 수 없습니다." }, { status: 404 });
  return Response.json({ ok: true });
}
