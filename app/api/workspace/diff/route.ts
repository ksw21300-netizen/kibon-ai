import { connection } from "next/server";
import { getWorkspaceDiff } from "@/lib/workspace";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const dir = (url.searchParams.get("dir") ?? "").trim();
  if (!dir) return Response.json({ error: "작업 폴더가 지정되지 않았습니다." }, { status: 400 });
  try {
    const summary = url.searchParams.get("summary") === "1";
    const diff = await getWorkspaceDiff(dir, summary);
    return Response.json(diff);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "변경사항을 불러오지 못했습니다." },
      { status: 400 },
    );
  }
}
