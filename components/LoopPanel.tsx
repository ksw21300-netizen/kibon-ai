"use client";

import { useCallback, useEffect, useState } from "react";
import { useSettings } from "@/lib/store";
import { useSkills } from "@/lib/skill-store";
import { modelDisplayName } from "@/lib/types";
import { PlayIcon, RefreshIcon, TrashIcon } from "./icons";

type LoopInfo = {
  id: string;
  name: string;
  prompt: string;
  scheduleKind: "interval" | "daily";
  scheduleValue: string;
  model: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  lastSessionId: string | null;
  createdAt: string;
  updatedAt: string;
};

type RunResponse = {
  loop?: LoopInfo;
  run?: { status: string; error: string | null; sessionId: string | null };
  error?: string;
};

type Props = {
  modelSource?: string | null;
  onOpenSession?: (id: string) => void;
  onLoopsChanged?: () => void;
};

function formatKst(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "short",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString("ko-KR");
  }
}

function scheduleLabel(loop: Pick<LoopInfo, "scheduleKind" | "scheduleValue">): string {
  if (loop.scheduleKind === "daily") return `매일 ${loop.scheduleValue} (한국 시간)`;
  const minutes = Number(loop.scheduleValue);
  if (minutes === 60) return "매시간";
  if (minutes > 60 && minutes % 60 === 0) return `${minutes / 60}시간마다`;
  return `${minutes}분마다`;
}

export default function LoopPanel({ modelSource, onOpenSession, onLoopsChanged }: Props) {
  const currentModel = useSettings((s) => s.model);
  const selectedSkillCount = useSkills((s) => s.selected.length);

  const [loops, setLoops] = useState<LoopInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [scheduleKind, setScheduleKind] = useState<"interval" | "daily">("interval");
  const [intervalMinutes, setIntervalMinutes] = useState("60");
  const [timeOfDay, setTimeOfDay] = useState("09:00");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch("/api/loops", { cache: "no-store" });
      const data = (await res.json()) as { loops?: LoopInfo[]; error?: string };
      if (!res.ok) throw new Error(data.error || "루프 목록을 불러오지 못했습니다.");
      setLoops(data.loops ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "루프 목록을 불러오지 못했습니다.");
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(true);
    const timer = window.setInterval(() => void load(false), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const createLoop = async () => {
    if (!prompt.trim() || saving) return;
    const settings = useSettings.getState();
    if (!settings.model) {
      setActionError("모델이 선택되지 않았습니다. 먼저 상단에서 모델을 고르세요.");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const config = {
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        system: settings.system,
        temperature: settings.temperature,
        contextTokens: settings.contextTokens,
        maxTokens: settings.maxTokens,
        responseStyle: settings.responseStyle,
        keepAlive: settings.keepAlive,
        toolsEnabled: settings.toolsEnabled,
        ragEnabled: settings.ragEnabled,
        embeddingModel: settings.embeddingModel,
        imageBackend: settings.imageBackend,
        imageEndpoint: settings.imageEndpoint,
        imageModel: settings.imageModel,
        ollama: modelSource === "ollama",
        skillIds: useSkills.getState().selected.map((s) => s.id),
      };
      const res = await fetch("/api/loops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          prompt,
          scheduleKind,
          scheduleValue: scheduleKind === "interval" ? intervalMinutes : timeOfDay,
          model: settings.model,
          config,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "루프를 만들지 못했습니다.");
      setName("");
      setPrompt("");
      await load(false);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "루프를 만들지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const toggleLoop = async (loop: LoopInfo) => {
    setBusyId(loop.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/loops/${loop.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !loop.enabled }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "루프를 수정하지 못했습니다.");
      await load(false);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "루프를 수정하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (loop: LoopInfo) => {
    if (runningId) return;
    setRunningId(loop.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/loops/${loop.id}/run`, { method: "POST" });
      const data = (await res.json()) as RunResponse;
      if (!res.ok) throw new Error(data.error || "루프를 실행하지 못했습니다.");
      await load(false);
      onLoopsChanged?.();
      if (data.run?.status === "error" && data.run.error) setActionError(data.run.error);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "루프를 실행하지 못했습니다.");
    } finally {
      setRunningId(null);
    }
  };

  const removeLoop = async (loop: LoopInfo) => {
    if (!window.confirm(`"${loop.name}" 루프를 삭제할까요?`)) return;
    setBusyId(loop.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/loops/${loop.id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "루프를 삭제하지 못했습니다.");
      await load(false);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "루프를 삭제하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold">루프</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
            정해진 주기로 프롬프트를 자동 실행하고 새 대화로 저장합니다. 지금 실행도 가능합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          title="루프 새로고침"
          aria-label="루프 새로고침"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line/80 bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <RefreshIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="mb-3 rounded-xl border border-line/80 bg-canvas/60 p-2.5">
        <p className="mb-2 text-[11px] font-medium">새 루프 만들기</p>
        <div className="space-y-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="이름 (선택 · 비우면 프롬프트 앞부분 사용)"
            aria-label="루프 이름"
            className="h-8 w-full rounded-lg border border-line/80 bg-surface px-2.5 text-xs outline-none placeholder:text-muted/70 focus:border-accent/40"
          />
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="매번 실행할 프롬프트를 입력하세요"
            aria-label="루프 프롬프트"
            className="w-full resize-none rounded-lg border border-line/80 bg-surface px-2.5 py-2 text-xs leading-relaxed outline-none placeholder:text-muted/70 focus:border-accent/40"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={scheduleKind}
              onChange={(e) => setScheduleKind(e.target.value === "daily" ? "daily" : "interval")}
              aria-label="루프 반복 방식"
              className="h-8 rounded-lg border border-line/80 bg-surface px-2 text-xs outline-none focus:border-accent/40"
            >
              <option value="interval">간격마다</option>
              <option value="daily">매일</option>
            </select>
            {scheduleKind === "interval" ? (
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(e.target.value)}
                  aria-label="반복 간격 (분)"
                  className="h-8 w-20 rounded-lg border border-line/80 bg-surface px-2 text-xs text-ink outline-none focus:border-accent/40"
                />
                분마다
              </label>
            ) : (
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                <input
                  type="time"
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value)}
                  aria-label="매일 실행 시간"
                  className="h-8 rounded-lg border border-line/80 bg-surface px-2 text-xs text-ink outline-none focus:border-accent/40"
                />
                한국 시간
              </label>
            )}
            <button
              type="button"
              onClick={() => void createLoop()}
              disabled={!prompt.trim() || saving}
              className="ml-auto h-8 shrink-0 rounded-lg bg-ink px-3 text-[11px] font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {saving ? "추가 중…" : "루프 추가"}
            </button>
          </div>
          <p className="text-[10px] leading-relaxed text-muted">
            현재 모델 <span className="font-medium text-ink/80">{currentModel ? modelDisplayName(currentModel) : "없음"}</span>
            {selectedSkillCount > 0 ? ` · 활성 스킬 ${selectedSkillCount}개` : ""} · 현재 연결·도구 설정으로 실행됩니다.
          </p>
        </div>
      </div>

      {error ? <p className="mb-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">{error}</p> : null}
      {actionError ? (
        <p className="mb-2 break-words rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">{actionError}</p>
      ) : null}

      {loading && loops.length === 0 ? (
        <p className="px-1 py-3 text-center text-[11px] text-muted">루프를 불러오는 중…</p>
      ) : loops.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line/80 px-3 py-3 text-[11px] leading-relaxed text-muted">
          아직 루프가 없습니다. 위에서 프롬프트와 반복 주기를 정해 추가하면 자동으로 실행됩니다.
        </p>
      ) : (
        <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
          {loops.map((loop) => {
            const busy = busyId === loop.id;
            const running = runningId === loop.id || loop.lastStatus === "running";
            return (
              <li key={loop.id} className="rounded-xl border border-line/80 bg-canvas/60 px-2.5 py-2">
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={loop.enabled}
                    disabled={busy}
                    onChange={() => void toggleLoop(loop)}
                    aria-label={`${loop.name} 자동 실행`}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{loop.name}</span>
                      <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-muted">
                        {loop.enabled ? "자동" : "꺼짐"}
                      </span>
                      {running ? (
                        <span className="shrink-0 rounded-full bg-accent/10 px-1.5 py-0.5 text-[9.5px] text-accent">실행 중…</span>
                      ) : loop.lastStatus === "done" ? (
                        <span className="shrink-0 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] text-emerald-700 dark:text-emerald-300">
                          성공
                        </span>
                      ) : loop.lastStatus === "error" ? (
                        <span className="shrink-0 rounded-full bg-danger/10 px-1.5 py-0.5 text-[9.5px] text-danger">오류</span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">{loop.prompt}</p>
                    <p className="mt-1 text-[10.5px] text-muted">
                      {scheduleLabel(loop)} · {modelDisplayName(loop.model)}
                      {loop.enabled && loop.nextRunAt ? ` · 다음: ${formatKst(loop.nextRunAt)}` : ""}
                    </p>
                    {loop.lastRunAt ? (
                      <p className="mt-0.5 text-[10px] text-muted/80">마지막 실행: {formatKst(loop.lastRunAt)}</p>
                    ) : null}
                    {loop.lastStatus === "error" && loop.lastError ? (
                      <p className="mt-0.5 break-words text-[10.5px] leading-relaxed text-danger">{loop.lastError}</p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void runNow(loop)}
                        disabled={runningId !== null || busy}
                        title="지금 실행"
                        aria-label={`${loop.name} 지금 실행`}
                        className="flex h-6 items-center gap-1 rounded-md border border-line/80 bg-surface px-1.5 text-[10.5px] transition-colors hover:bg-surface-2 disabled:opacity-40"
                      >
                        <PlayIcon className="h-2.5 w-2.5" />
                        {runningId === loop.id ? "실행 중…" : "지금 실행"}
                      </button>
                      {loop.lastSessionId && onOpenSession ? (
                        <button
                          type="button"
                          onClick={() => onOpenSession(loop.lastSessionId as string)}
                          aria-label={`${loop.name} 결과 열기`}
                          className="h-6 rounded-md border border-line/80 bg-surface px-1.5 text-[10.5px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                        >
                          결과 열기
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    title="루프 삭제"
                    aria-label={`${loop.name} 루프 삭제`}
                    disabled={busy}
                    onClick={() => void removeLoop(loop)}
                    className="rounded-md p-1 text-muted transition-colors hover:bg-surface-2 hover:text-danger disabled:opacity-40"
                  >
                    <TrashIcon className="h-3 w-3" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2.5 px-1 text-[10.5px] leading-relaxed text-muted">
        자동 실행은 Kibon Chat 서버가 켜져 있는 동안 동작합니다. 꺼져 있는 동안 지난 실행은 다음 시작 시 1회
        따라잡습니다.
      </p>
    </div>
  );
}
