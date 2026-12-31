import { connection } from "next/server";
import { listWorkspaceTree } from "@/lib/workspace";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const dir = url.searchParams.get("dir") ?? "";
  try {
    return Response.json(listWorkspaceTree(dir));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "파일 목록을 불러오지 못했습니다." },
      { status: 400 },
    );
  }
}
