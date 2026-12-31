import fs from "node:fs";
import { connection } from "next/server";
import { getWorkspaceFilePreview, getWorkspaceRawFile } from "@/lib/workspace";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const dir = url.searchParams.get("dir") ?? "";
  const relPath = url.searchParams.get("path") ?? "";
  if (!relPath.trim()) {
    return Response.json({ error: "파일 경로가 지정되지 않았습니다." }, { status: 400 });
  }
  try {
    if (url.searchParams.get("raw") === "1") {
      const raw = getWorkspaceRawFile(dir, relPath);
      const buffer = await fs.promises.readFile(raw.absPath);
      const attachment = url.searchParams.get("download") === "1";
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type": raw.mime,
          "Content-Length": String(raw.size),
          "Content-Disposition": `${attachment ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(raw.name)}`,
          "Cache-Control": "no-store",
        },
      });
    }
    return Response.json(getWorkspaceFilePreview(dir, relPath));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "파일을 불러오지 못했습니다." },
      { status: 400 },
    );
  }
}
