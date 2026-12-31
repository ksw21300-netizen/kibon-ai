/** Pull (download) an Ollama model and stream progress as SSE. */
export async function POST(request: Request) {
  let body: { baseUrl?: string; model?: string } = {};
  try {
    body = (await request.json()) as { baseUrl?: string; model?: string };
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const model = String(body.model ?? "").trim();
  if (!model) return Response.json({ error: "모델 이름을 입력하세요." }, { status: 400 });

  const root = String(body.baseUrl || "http://localhost:11434/v1").replace(/\/v1\/?$/, "").replace(/\/+$/, "");
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      try {
        const res = await fetch(`${root}/api/pull`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, stream: true }),
          signal: request.signal,
        });
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => "");
          throw new Error(text || `모델 받기 실패 (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            try {
              const event = JSON.parse(line) as {
                status?: string;
                total?: number;
                completed?: number;
                error?: string;
              };
              if (event.error) throw new Error(event.error);
              const percent = event.total ? Math.round(((event.completed ?? 0) / event.total) * 100) : undefined;
              send({ type: "progress", status: event.status ?? "", total: event.total, completed: event.completed, percent });
            } catch (parseError) {
              if (parseError instanceof Error && !/JSON/.test(parseError.message)) throw parseError;
            }
          }
        }
        send({ type: "done" });
      } catch (error) {
        if (!request.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error);
          send({
            type: "error",
            error: /connection|fetch failed|ECONNREFUSED/i.test(message)
              ? "Ollama 서버에 연결할 수 없습니다."
              : message,
          });
        }
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
