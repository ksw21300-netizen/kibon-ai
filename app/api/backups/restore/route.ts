import { listBackups, restoreBackup } from "@/lib/backup";

export async function POST(request: Request) {
  let body: { name?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  if (!name) return Response.json({ error: "복원할 백업 이름이 없습니다." }, { status: 400 });
  try {
    const result = await restoreBackup(name);
    return Response.json({ ...result, backups: listBackups() });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "복원하지 못했습니다." },
      { status: 500 },
    );
  }
}
