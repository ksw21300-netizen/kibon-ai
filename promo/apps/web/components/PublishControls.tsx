"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, Save } from "lucide-react";

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) || `요청 실패 (${res.status})`);
  return data;
}

export default function PublishControls({
  enabled,
  mode,
  dailyTarget,
  useAi,
}: {
  enabled: boolean;
  mode: string;
  dailyTarget: number;
  useAi: boolean;
}) {
  const router = useRouter();
  const [auto, setAuto] = useState(enabled);
  const [modeState, setModeState] = useState(mode === "real" ? "real" : "preview");
  const [target, setTarget] = useState(dailyTarget);
  const [useAiState, setUseAiState] = useState(useAi);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function run(fn: () => Promise<unknown>, label: string, doneMsg: string) {
    setBusy(label);
    setErr("");
    setMsg("");
    try {
      await fn();
      setMsg(doneMsg);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="section-title">자동 운영</div>
          <div className="mt-1 text-xs leading-relaxed text-muted">
            45초마다 스스로 점검합니다. 오늘 목표만큼 콘텐츠를 생성 → AI 검수 통과 시 자동 승인 → 배포.
            플랜이 떨어지면 새 주제로 계속 이어서 만듭니다.
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            const next = !auto;
            setAuto(next);
            run(() => api("/api/auto", "POST", { action: "toggle", enabled: next }), "toggle", next ? "자동 운영을 켰습니다." : "자동 운영을 껐습니다.");
          }}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${auto ? "bg-accent" : "bg-[#d8d3c7]"}`}
          aria-label="자동 운영 전환"
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${auto ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label">하루 목표 (개)</label>
          <input
            type="number"
            min={1}
            max={12}
            className="input"
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
          />
        </div>
        <div>
          <label className="label">발행 방식</label>
          <select className="input" value={modeState} onChange={(e) => setModeState(e.target.value)}>
            <option value="preview">미리보기 발행 (안전)</option>
            <option value="real">실제 채널 발행 (연결 필요)</option>
          </select>
        </div>
        <div>
          <label className="label">AI 사용</label>
          <select className="input" value={useAiState ? "on" : "off"} onChange={(e) => setUseAiState(e.target.value === "on")}>
            <option value="on">AI 모델 (설정 시)</option>
            <option value="off">템플릿 엔진만</option>
          </select>
        </div>
      </div>
      <div className="mt-3 rounded-xl bg-surface2/70 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted">
        <b className="text-ink">미리보기 발행</b>은 로그인 없이도 노비스 프리뷰 페이지에 게시하고 시뮬레이션 지표로 성과 분석을 채웁니다.
        <b className="text-ink"> 실제 발행</b>은 설정에서 연결한 계정(인스타·스레드 API / 네이버 브라우저 세션)으로 게시하며, 연결이 없으면 자동으로 미리보기로 폴백합니다.
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={!!busy}
          onClick={() =>
            run(
              () =>
                api("/api/auto", "POST", {
                  action: "settings",
                  auto_mode: modeState,
                  dailyTarget: target,
                  auto_use_ai: useAiState,
                }),
              "save",
              "자동 운영 설정을 저장했습니다.",
            )
          }
        >
          {busy === "save" ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} 설정 저장
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!!busy}
          onClick={() => run(() => api("/api/auto", "POST", { action: "run" }), "run", "자동 작업 1회 실행 완료 — 새 콘텐츠/발행을 확인하세요.")}
        >
          {busy === "run" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} 지금 1회 실행
        </button>
        {auto ? (
          <span className="text-[11.5px] font-bold text-ok">● 자동 운영 켜짐</span>
        ) : (
          <span className="text-[11.5px] font-bold text-muted">○ 자동 운영 꺼짐</span>
        )}
        {msg && <span className="text-[11.5px] font-semibold text-ok">{msg}</span>}
        {err && <span className="text-[11.5px] font-semibold text-danger">{err}</span>}
      </div>
    </div>
  );
}
