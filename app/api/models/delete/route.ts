/** Delete an Ollama model. */
export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const name = (url.searchParams.get("name") ?? "").trim();
  if (!name) return Response.json({ error: "모델 이름이 없습니다." }, { status: 400 });

  const root = (url.searchParams.get("baseUrl") || "http://localhost:11434/v1")
    .replace(/\/v1\/?$/, "")
    .replace(/\/+$/, "");

  try {
    let res = await fetch(`${root}/api/delete`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name }),
    });
    if (!res.ok) {
      // older Ollama versions expect { name }
      res = await fetch(`${root}/api/delete`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return Response.json({ error: text || `삭제 실패 (${res.status})` }, { status: 400 });
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Ollama 서버에 연결할 수 없습니다." }, { status: 502 });
  }
}
