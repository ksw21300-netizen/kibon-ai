import fs from "node:fs";
import { backupPath } from "@/lib/backup";

type Params = { params: Promise<{ name: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { name } = await params;
  try {
    const file = backupPath(decodeURIComponent(name));
    const data = fs.readFileSync(file);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": String(data.length),
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "백업 파일을 찾을 수 없습니다." },
      { status: 404 },
    );
  }
}
