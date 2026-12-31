"use client";

import { useEffect, useState } from "react";
import type { KnowledgeStatus } from "@/lib/rag";
import type { Settings } from "@/lib/types";

type Props = {
  draft: Settings;
  onPatch: (patch: Partial<Settings>) => void;
};

export default function KnowledgePanel({ draft, onPatch }: Props) {
  const [status, setStatus] = useState<KnowledgeStatus | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/knowledge", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: KnowledgeStatus) => {
        if (!cancelled) setStatus(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const runIndex = async () => {
    setIndexing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: draft.baseUrl,
          apiKey: draft.apiKey,
          embeddingModel: draft.embeddingModel,
        }),
      });
      const data = (await res.json()) as KnowledgeStatus & { error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? "색인에 실패했습니다.");
      setStatus(data);
      setMessage(`색인 완료: 파일 ${data.indexedFiles}개, 청크 ${data.chunks}개`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "색인에 실패했습니다.");
    } finally {
      setIndexing(false);
    }
  };

  return (
    <div className="space-y-5">
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line/80 bg-canvas/60 p-3">
        <input
          type="checkbox"
          checked={draft.ragEnabled}
          onChange={(e) => onPatch({ ragEnabled: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
        />
        <span>
          <span className="block text-[13px] font-medium">대화에 지식창고 사용</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
            질문과 관련된 지식창고 내용을 찾아 시스템 프롬프트에 넣습니다. 답변 아래에 출처 파일이 표시됩니다.
            (색인이 되어 있어야 동작)
          </span>
        </span>
      </label>

      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line/80 bg-canvas/60 p-3">
        <input
          type="checkbox"
          checked={draft.toolsEnabled}
          onChange={(e) => onPatch({ toolsEnabled: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
        />
        <span>
          <span className="block text-[13px] font-medium">도구 사용 (에이전트)</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
            모델이 필요할 때 직접 도구를 호출합니다: 현재 시간, 계산, 프로젝트 폴더의 파일 읽기·목록 보기.
            도구 호출 내용은 답변에 배지로 표시됩니다.
          </span>
        </span>
      </label>

      <div>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium">임베딩 모델</span>
          <input
            type="text"
            value={draft.embeddingModel}
            onChange={(e) => onPatch({ embeddingModel: e.target.value })}
            placeholder="nomic-embed-text"
            spellCheck={false}
            className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
          />
          <span className="mt-1.5 block text-[11px] leading-relaxed text-muted">
            Ollama를 쓴다면 터미널에서 <code>ollama pull {draft.embeddingModel || "nomic-embed-text"}</code> 를 한 번
            실행해야 합니다. OpenAI 호환 서버라면 그 서버의 임베딩 모델 이름을 넣으세요.
          </span>
        </label>
      </div>

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <p className="mb-2 text-[13px] font-medium">지식창고 상태</p>
        <div className="space-y-1 text-xs text-muted">
          <p>
            폴더: <code className="text-[11px]">{status?.dir ?? "knowledge/"}</code>
          </p>
          <p>
            파일 {status?.filesOnDisk ?? 0}개 · 색인된 파일 {status?.indexedFiles ?? 0}개 · 청크 {status?.chunks ?? 0}
            개
          </p>
          <p>
            마지막 색인:{" "}
            {status?.indexedAt ? new Date(status.indexedAt).toLocaleString("ko-KR") : "아직 없음"}
            {status?.model ? ` (${status.model})` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runIndex()}
          disabled={indexing}
          className="mt-3 rounded-xl bg-ink px-3.5 py-2 text-xs font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {indexing ? "색인 중…" : "지식창고 색인하기"}
        </button>
        {message ? <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">{message}</p> : null}
        {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          색인하기 전에 설정을 <b>저장</b>하지 않아도 위 입력값(서버 주소·API 키·임베딩 모델)으로 바로 실행됩니다.
        </p>
      </div>
    </div>
  );
}
