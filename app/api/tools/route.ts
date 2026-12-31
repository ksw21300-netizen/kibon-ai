import path from "node:path";
import { eq } from "drizzle-orm";
import { getAppToolDefinitions, runAppTool } from "@/lib/app-tools";
import { gateToolExecution } from "@/lib/approvals";
import { db, schema } from "@/lib/db";
import { logToolRun } from "@/lib/tool-logs";
import { safeResolveWorkingDir } from "@/lib/workspace";

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
const REJECTED_TEXT = "사용자가 도구 실행을 승인하지 않았습니다.";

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
    workingDir?: unknown;
    sessionId?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  if (!name) return Response.json({ error: "도구 이름이 없습니다." }, { status: 400 });

  const sessionId = typeof body.sessionId === "string" && body.sessionId.trim() ? body.sessionId.trim() : null;
  let root = safeResolveWorkingDir(body.workingDir);
  if (!root && sessionId) {
    const session = db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).get();
    root = safeResolveWorkingDir(session?.workingDir);
  }
  const toolRoot = root || process.cwd();

  const args = body.args ?? {};
  const gate = await gateToolExecution({
    sessionId,
    toolName: name,
    args,
    signal: request.signal,
  });
  if (!gate.approved) {
    logToolRun({ sessionId, toolName: name, args, result: REJECTED_TEXT, approved: false, source: "mcp" });
    return Response.json({ args: typeof args === "string" ? args : JSON.stringify(args), result: REJECTED_TEXT });
  }

  const result = await runAppTool(name, args, {
    root: toolRoot,
    sessionId: sessionId ?? undefined,
    source: "mcp",
    uploadsDir: UPLOADS_DIR,
    imageBackend: body.imageBackend === "local" ? "local" : "filter",
    imageEndpoint: typeof body.imageEndpoint === "string" ? body.imageEndpoint : undefined,
    imageModel: typeof body.imageModel === "string" ? body.imageModel : undefined,
    lastImage: typeof body.lastImage === "string" ? body.lastImage : undefined,
  });
  logToolRun({ sessionId, toolName: name, args, result: result.result, approved: true, source: "mcp" });
  return Response.json(result);
}
