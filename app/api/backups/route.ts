import { connection } from "next/server";
import { createBackup, listBackups } from "@/lib/backup";
import { getServerSettings } from "@/lib/server-settings";

export async function GET() {
  await connection();
  return Response.json({ backups: listBackups(), settings: getServerSettings().backups });
}

export async function POST() {
  try {
    const backup = await createBackup();
    return Response.json({ backup, backups: listBackups() }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "백업을 만들지 못했습니다." },
      { status: 500 },
    );
  }
}
