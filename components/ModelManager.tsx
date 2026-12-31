"use client";

import { useCallback, useEffect, useState } from "react";
import { useSettings } from "@/lib/store";
import { modelDisplayName, type ModelInfo } from "@/lib/types";
import { RefreshIcon, TrashIcon } from "./icons";

type Props = {
  models: ModelInfo[];
  onRefresh: () => void;
};

type ClaudeStatusInfo = {
  installed: boolean;
  loggedIn: boolean;
  plan: string | null;
  authMethod: string | null;
};

type CodexStatusInfo = {
  installed: boolean;
  loggedIn: boolean;
  authMethod: string | null;
};

type HermesStatusInfo = {
  installed: boolean;
  loggedIn: boolean;
  model: string | null;
  provider: string | null;
  profile: string | null;
  gatewayRunning: boolean;
};

const CAP_LABELS: Record<string, string> = {
  tools: "도구",
  vision: "이미지",
  thinking: "생각",
  embedding: "임베딩",
};

function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  const gb = bytes / 1_000_000_000;
  return gb >= 1 ? `${gb.toFixed(1)}GB` : `${Math.round(bytes / 1_000_000)}MB`;
}

function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(tokens / 1000)}k`;
}

export default function ModelManager({ models, onRefresh }: Props) {
  const baseUrl = useSettings((s) => s.baseUrl);
  const [modelInput, setModelInput] = useState("");
  const [pulling, setPulling] = useState(false);
  const [progress, setProgress] = useState<{ status: string; percent?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [claudeStatus, setClaudeStatus] = useState<ClaudeStatusInfo | null>(null);
  const [claudeFailed, setClaudeFailed] = useState(false);
  const [codexStatus, setCodexStatus] = useState<CodexStatusInfo | null>(null);
  const [codexFailed, setCodexFailed] = useState(false);
  const [hermesStatus, setHermesStatus] = useState<HermesStatusInfo | null>(null);
  const [hermesFailed, setHermesFailed] = useState(false);

  const loadSubscriptionStatuses = useCallback(async () => {
    const [claudeRes, codexRes, hermesRes] = await Promise.allSettled([
      fetch("/api/claude/status", { cache: "no-store" }),
      fetch("/api/codex/status", { cache: "no-store" }),
      fetch("/api/hermes/status", { cache: "no-store" }),
    ]);

    if (claudeRes.status === "fulfilled" && claudeRes.value.ok) {
      try {
        setClaudeStatus((await claudeRes.value.json()) as ClaudeStatusInfo);
        setClaudeFailed(false);
      } catch {
        setClaudeFailed(true);
      }
    } else {
      setClaudeFailed(true);
    }

    if (codexRes.status === "fulfilled" && codexRes.value.ok) {
      try {
        setCodexStatus((await codexRes.value.json()) as CodexStatusInfo);
        setCodexFailed(false);
      } catch {
        setCodexFailed(true);
      }
    } else {
      setCodexFailed(true);
    }

    if (hermesRes.status === "fulfilled" && hermesRes.value.ok) {
      try {
        setHermesStatus((await hermesRes.value.json()) as HermesStatusInfo);
        setHermesFailed(false);
      } catch {
        setHermesFailed(true);
      }
    } else {
      setHermesFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSubscriptionStatuses();
  }, [loadSubscriptionStatuses]);

  const refreshAll = () => {
    onRefresh();
    void loadSubscriptionStatuses();
  };

  const pull = async () => {
    const name = modelInput.trim();
    if (!name || pulling) return;
    setPulling(true);
    setError(null);
    setProgress({ status: "시작 중…" });
    try {
      const res = await fetch("/api/models/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl, model: name }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "모델 받기에 실패했습니다.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const line = raw.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          let evt: { type?: string; status?: string; percent?: number; error?: string };
          try {
            evt = JSON.parse(line.slice(6)) as typeof evt;
          } catch {
            continue;
          }
          if (evt.type === "progress") {
            setProgress({ status: evt.status ?? "받는 중…", percent: evt.percent });
          } else if (evt.type === "error") {
            throw new Error(evt.error ?? "모델 받기에 실패했습니다.");
          } else if (evt.type === "done") {
            finished = true;
          }
        }
      }
      if (finished) {
        setProgress({ status: "완료", percent: 100 });
        setModelInput("");
        refreshAll();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "모델 받기에 실패했습니다.");
      setProgress(null);
    } finally {
      setPulling(false);
    }
  };

  const remove = async (name: string) => {
    if (!window.confirm(`'${name}' 모델을 삭제할까요?`)) return;
    setDeleting(name);
    setError(null);
    try {
      const res = await fetch(`/api/models/delete?name=${encodeURIComponent(name)}&baseUrl=${encodeURIComponent(baseUrl)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "삭제 실패");
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "삭제 실패");
    } finally {
      setDeleting(null);
    }
  };

  const claudeBadge = claudeFailed
    ? { label: "확인 불가", cls: "border-line bg-surface-2 text-muted" }
    : !claudeStatus
      ? { label: "확인 중…", cls: "border-line bg-surface-2 text-muted" }
      : claudeStatus.loggedIn
        ? { label: "연결됨", cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" }
        : claudeStatus.installed
          ? { label: "로그인 필요", cls: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300" }
          : { label: "CLI 없음", cls: "border-line bg-surface-2 text-muted" };

  const codexBadge = codexFailed
    ? { label: "확인 불가", cls: "border-line bg-surface-2 text-muted" }
    : !codexStatus
      ? { label: "확인 중…", cls: "border-line bg-surface-2 text-muted" }
      : codexStatus.loggedIn
        ? { label: "연결됨", cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" }
        : codexStatus.installed
          ? { label: "로그인 필요", cls: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300" }
          : { label: "CLI 없음", cls: "border-line bg-surface-2 text-muted" };

  const hermesBadge = hermesFailed
    ? { label: "확인 불가", cls: "border-line bg-surface-2 text-muted" }
    : !hermesStatus
      ? { label: "확인 중…", cls: "border-line bg-surface-2 text-muted" }
      : !hermesStatus.installed
        ? { label: "CLI 없음", cls: "border-line bg-surface-2 text-muted" }
        : hermesStatus.loggedIn
          ? { label: "연결됨", cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" }
          : { label: "설정 필요", cls: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300" };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium">Hermes Agent (로컬 에이전트)</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              이 컴퓨터의 Hermes Agent 활성 프로필을 그대로 사용합니다. 모델 선택에서 Hermes Agent를 고르면
              Hermes의 SOUL·스킬·메모리·터미널/브라우저 도구로 작업하고 결과를 이 대화로 가져옵니다.
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${hermesBadge.cls}`}>
            {hermesBadge.label}
          </span>
        </div>
        {hermesStatus?.loggedIn ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            {hermesStatus.profile ? `${hermesStatus.profile} 프로필` : "활성 프로필"} 연결됨
            {hermesStatus.model ? ` · ${hermesStatus.model}` : ""}
            {hermesStatus.provider ? ` (${hermesStatus.provider})` : ""}
            {hermesStatus.gatewayRunning ? " · 게이트웨이 실행 중" : ""} · 스트리밍과 도구 실행 결과를 표시합니다.
          </p>
        ) : hermesStatus?.installed && !hermesFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            Hermes Agent CLI는 설치되어 있지만 활성 프로필의 모델/프로바이더 설정을 찾지 못했습니다. 터미널에서{" "}
            <code>hermes setup</code> 또는 <code>hermes model</code>로 설정한 뒤 새로고침하세요.
          </p>
        ) : hermesStatus && !hermesStatus.installed && !hermesFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            Hermes Agent가 필요합니다. Hermes Agent 앱을 설치하거나 <code>HERMES_CLI_PATH</code> 환경변수로 CLI 경로를
            지정하세요.
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium">Claude 구독 (Claude Code)</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              이 컴퓨터에 로그인된 Claude 구독을 그대로 사용합니다. 모델 선택에서 Claude Sonnet · Opus · Haiku를
              고르면 구독 계정으로 답변합니다.
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${claudeBadge.cls}`}>
            {claudeBadge.label}
          </span>
        </div>
        {claudeStatus?.loggedIn ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            {claudeStatus.plan ? `${claudeStatus.plan.toUpperCase()} 구독` : "Claude 구독"} 연결됨 · 이미지 인식과 앱 도구를
            그대로 사용할 수 있습니다.
          </p>
        ) : claudeStatus?.installed && !claudeFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            터미널에서 <code>claude auth login</code>을 실행해 구독 계정으로 로그인한 뒤 새로고침하세요.
          </p>
        ) : claudeStatus && !claudeStatus.installed && !claudeFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            Claude Code CLI가 필요합니다. Claude Code를 설치한 뒤{" "}
            <code>claude auth login</code>으로 로그인하세요.
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium">ChatGPT Codex (Codex CLI)</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              이 컴퓨터에 로그인된 ChatGPT 계정의 Codex CLI를 그대로 사용합니다. 모델 선택에서 Codex GPT 모델을
              고르면 ChatGPT 계정으로 답변합니다.
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${codexBadge.cls}`}>
            {codexBadge.label}
          </span>
        </div>
        {codexStatus?.loggedIn ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            {codexStatus.authMethod === "apikey" ? "API 키" : "ChatGPT 계정"} 연결됨 · 스트리밍 · 이미지 인식 · 앱 도구를
            그대로 사용할 수 있습니다.
          </p>
        ) : codexStatus?.installed && !codexFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            터미널에서 <code>codex login</code>을 실행해 ChatGPT 계정으로 로그인한 뒤 새로고침하세요.
          </p>
        ) : codexStatus && !codexStatus.installed && !codexFailed ? (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            Codex CLI가 필요합니다. Codex CLI를 설치한 뒤 <code>codex login</code>으로 로그인하세요.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-between">
        <p className="text-[13px] font-medium">설치된 모델 ({models.length})</p>
        <button
          type="button"
          onClick={refreshAll}
          className="flex items-center gap-1.5 rounded-xl border border-line/80 bg-surface px-2.5 py-1.5 text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <RefreshIcon className="h-3.5 w-3.5" /> 새로고침
        </button>
      </div>

      {models.length === 0 ? (
        <p className="rounded-2xl border border-line/80 bg-canvas/60 px-4 py-3 text-xs text-muted">
          모델이 없습니다. 아래에서 모델 이름을 입력해 받아보세요.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {models.map((m) => {
            const isClaude = m.provider === "claude";
            const isCodex = m.provider === "codex";
            const isHermes = m.provider === "hermes";
            const isSubscription = isClaude || isCodex || isHermes;
            return (
              <li key={m.id} className="flex items-center gap-2 rounded-2xl border border-line/80 bg-canvas/60 px-3 py-2">
                <span
                  title={
                    isClaude
                      ? "Claude 구독 모델"
                      : isCodex
                        ? "ChatGPT Codex 모델"
                        : isHermes
                          ? "Hermes Agent 모델"
                          : m.running
                            ? "메모리에 로드됨"
                            : "메모리에 없음"
                  }
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isSubscription ? "bg-accent" : m.running ? "bg-emerald-500" : "bg-line"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="truncate text-xs font-medium">{m.label ?? modelDisplayName(m.id)}</p>
                    {isClaude ? (
                      <span className="shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                        구독
                      </span>
                    ) : isCodex ? (
                      <span className="shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                        Codex
                      </span>
                    ) : isHermes ? (
                      <span className="shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                        Hermes
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                    {isSubscription ? (
                      <span className="font-mono text-[10px]">
                        {m.id} · {isClaude ? "Claude Code" : isCodex ? "Codex CLI" : "Hermes CLI"}
                      </span>
                    ) : null}
                    {m.size ? <span>{formatBytes(m.size)}</span> : null}
                    {m.context ? <span>컨텍스트 {formatContext(m.context)}</span> : null}
                    {m.running ? <span className="text-emerald-600 dark:text-emerald-400">로드됨</span> : null}
                    {(m.capabilities ?? []).map((c) => (
                      <span key={c} className="rounded bg-surface-2 px-1.5 py-0.5">
                        {CAP_LABELS[c] ?? c}
                      </span>
                    ))}
                  </p>
                </div>
                {!isSubscription ? (
                  <button
                    type="button"
                    title="모델 삭제"
                    aria-label={`${m.id} 삭제`}
                    disabled={deleting === m.id}
                    onClick={() => void remove(m.id)}
                    className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-danger disabled:opacity-40"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <p className="mb-2 text-[13px] font-medium">새 모델 받기 (Ollama)</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void pull();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            placeholder="예: qwen3:32b, qwen3:8b, nomic-embed-text"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-xl border border-line/80 bg-surface px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
          />
          <button
            type="submit"
            disabled={pulling || !modelInput.trim()}
            className="rounded-xl bg-ink px-3.5 py-2 text-xs font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {pulling ? "받는 중…" : "받기"}
          </button>
        </form>
        {progress ? (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] text-muted">
              <span className="truncate">{progress.status}</span>
              {typeof progress.percent === "number" ? <span>{progress.percent}%</span> : null}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${progress.percent ?? 10}%` }}
              />
            </div>
          </div>
        ) : null}
        {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          모델 받기·삭제는 Ollama 서버에서만 동작합니다. 현재 서버: <code>{baseUrl}</code>
        </p>
      </div>
    </div>
  );
}
