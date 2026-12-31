import { rememberAppOrigin } from "@/lib/app-origin";
import {
  createPlugin,
  listPluginsWithStatus,
  parsePluginArgs,
  parsePluginEnv,
  toPluginInfo,
} from "@/lib/plugins";

export async function GET(request: Request) {
  rememberAppOrigin(request);
  const plugins = await listPluginsWithStatus();
  return Response.json({ plugins });
}

export async function POST(request: Request) {
  rememberAppOrigin(request);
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
    const command = String(body.command ?? "").trim();
    if (!command) return Response.json({ error: "MCP 서버 명령(command)을 입력하세요." }, { status: 400 });
    const row = createPlugin({
      name: typeof body.name === "string" ? body.name : undefined,
      command,
      args: parsePluginArgs(
        typeof body.args === "string" || Array.isArray(body.args)
          ? (body.args as string | string[])
          : undefined,
      ),
      env: parsePluginEnv(
        typeof body.env === "string" || (body.env && typeof body.env === "object")
          ? (body.env as string | Record<string, string>)
          : undefined,
      ),
      enabled: body.enabled !== false,
    });
    return Response.json({ plugin: toPluginInfo(row) }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "플러그인을 추가하지 못했습니다." },
      { status: 400 },
    );
  }
}
