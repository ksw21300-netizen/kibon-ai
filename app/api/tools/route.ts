import path from "node:path";
import { getAppToolDefinitions, runAppTool } from "@/lib/app-tools";

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");

/** MCP-style tool descriptors for the local Claude Code bridge. */
export async function GET() {
  const defs = await getAppToolDefinitions();
  return Response.json({
    tools: defs.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      inputSchema: t.function.parameters,
    })),
  });
}

/** Execute one app tool for the local Claude Code MCP bridge. */
export async function POST(request: Request) {
  let body: {
    name?: unknown;
    args?: unknown;
    imageBackend?: unknown;
    imageEndpoint?: unknown;
    imageModel?: unknown;
    lastImage?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  if (!name) return Response.json({ error: "도구 이름이 없습니다." }, { status: 400 });

  const result = await runAppTool(name, body.args ?? {}, {
    root: process.cwd(),
    uploadsDir: UPLOADS_DIR,
    imageBackend: body.imageBackend === "local" ? "local" : "filter",
    imageEndpoint: typeof body.imageEndpoint === "string" ? body.imageEndpoint : undefined,
    imageModel: typeof body.imageModel === "string" ? body.imageModel : undefined,
    lastImage: typeof body.lastImage === "string" ? body.lastImage : undefined,
  });
  return Response.json(result);
}
