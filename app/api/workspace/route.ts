import { connection } from "next/server";
import { browseWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const dir = url.searchParams.get("path");
  try {
    return Response.json(browseWorkspace(dir));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "폴더를 읽지 못했습니다." },
      { status: 400 },
    );
  }
}
