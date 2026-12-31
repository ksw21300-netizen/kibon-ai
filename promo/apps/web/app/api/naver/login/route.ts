import { NextRequest } from "next/server";
import { spawn } from "node:child_process";
import path from "node:path";
import { errorResponse, ok } from "@/lib/api";
import { DATA_DIR } from "@/lib/db";

export async function POST(_req: NextRequest) {
  try {
    const script = path.join(process.cwd(), "scripts", "naver-login.mjs");
    const child = spawn(process.execPath, [script], {
      cwd: process.cwd(),
      env: { ...process.env, NOVIS_DATA_DIR: DATA_DIR },
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return ok({
      ok: true,
      message:
        "브라우저 창이 열립니다. 네이버에 로그인한 뒤 창을 닫으면 세션이 저장되어 자동 게시에 사용됩니다. (실행 환경에 화면이 없으면 로그가 data/naver-login.log에 남습니다)",
    });
  } catch (e) {
    return errorResponse(e);
  }
}
