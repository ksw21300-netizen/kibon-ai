import { MAX_ATTACHMENT_SIZE, UPLOADS_DIR, saveAttachment } from "@/lib/attachments";

export { UPLOADS_DIR };

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "파일을 읽지 못했습니다." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "파일이 없습니다." }, { status: 400 });
  if (file.size > MAX_ATTACHMENT_SIZE) {
    return Response.json(
      { error: `파일이 너무 큽니다 (최대 ${Math.round(MAX_ATTACHMENT_SIZE / 1_000_000)}MB).` },
      { status: 400 },
    );
  }

  try {
    const saved = await saveAttachment(file);
    return Response.json(saved);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "파일을 해석하지 못했습니다." },
      { status: 400 },
    );
  }
}
