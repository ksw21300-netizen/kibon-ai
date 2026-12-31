import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { saveAttachment, type SavedAttachment } from "@/lib/attachments";
import { deleteStoredKey, getStoredJson, setStoredJson } from "@/lib/server-settings";

export type SharePayload = {
  id: string;
  title: string;
  text: string;
  url: string;
  attachments: SavedAttachment[];
  notes: string[];
  createdAt: string;
};

function shareKey(token: string): string {
  return `share:${token}`;
}

export async function GET(request: Request) {
  await connection();
  const token = (new URL(request.url).searchParams.get("token") ?? "").trim();
  if (!token) return Response.json({ error: "token이 필요합니다." }, { status: 400 });
  const payload = getStoredJson<SharePayload | null>(shareKey(token), null);
  if (!payload) return Response.json({ error: "공유 내용을 찾을 수 없습니다." }, { status: 404 });
  deleteStoredKey(shareKey(token));
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.redirect(new URL("/?shareError=1", request.url), 303);
  }
  const str = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const title = str("title").slice(0, 300);
  const text = str("text").slice(0, 12_000);
  const url = str("url").slice(0, 2000);
  const attachments: SavedAttachment[] = [];
  const notes: string[] = [];

  const files: File[] = [];
  for (const key of ["files", "file", "sharedFiles"]) {
    for (const entry of form.getAll(key)) {
      if (entry instanceof File && entry.size > 0) files.push(entry);
    }
  }
  for (const file of files.slice(0, 8)) {
    try {
      attachments.push(await saveAttachment(file));
    } catch (error) {
      notes.push(`${file.name}: ${error instanceof Error ? error.message : "파일을 읽지 못했습니다."}`);
    }
  }

  const id = randomUUID().slice(0, 12);
  const payload: SharePayload = {
    id,
    title,
    text,
    url,
    attachments,
    notes,
    createdAt: new Date().toISOString(),
  };
  setStoredJson(shareKey(id), payload);
  return Response.redirect(new URL(`/?share=${encodeURIComponent(id)}`, request.url), 303);
}
