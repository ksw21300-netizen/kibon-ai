"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_SETTINGS, useSettings } from "@/lib/store";
import { PRESETS, RESPONSE_STYLES, type ModelInfo, type Settings } from "@/lib/types";
import KnowledgePanel from "./KnowledgePanel";
import ModelManager from "./ModelManager";
import {
  BackupPanel,
  MemoryPanel,
  NotificationsPanel,
  RoutingPanel,
  SafetyPanel,
  UsagePanel,
} from "./SettingsPanels";
import { XIcon } from "./icons";
import { BrandMark } from "./Brand";

type Props = {
  onClose: () => void;
  models: ModelInfo[];
  onRefreshModels: () => void;
  activeSessionId?: string | null;
  workingDir?: string | null;
};

type Tab =
  | "general"
  | "knowledge"
  | "models"
  | "memory"
  | "routing"
  | "notifications"
  | "safety"
  | "usage"
  | "backup";

export default function SettingsDialog({
  onClose,
  models,
  onRefreshModels,
  activeSessionId = null,
  workingDir = null,
}: Props) {
  const update = useSettings((s) => s.update);
  const [tab, setTab] = useState<Tab>("general");
  const [draft, setDraft] = useState<Settings>(() => {
    const s = useSettings.getState();
    return {
      baseUrl: s.baseUrl,
      apiKey: s.apiKey,
      model: s.model,
      system: s.system,
      temperature: s.temperature,
      contextTokens: s.contextTokens,
      maxTokens: s.maxTokens,
      responseStyle: s.responseStyle,
      theme: s.theme,
      keepAlive: s.keepAlive,
      toolsEnabled: s.toolsEnabled,
      ragEnabled: s.ragEnabled,
      embeddingModel: s.embeddingModel,
      compareModel: s.compareModel,
      imageBackend: s.imageBackend,
      imageEndpoint: s.imageEndpoint,
      imageModel: s.imageModel,
    };
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const patch = (p: Partial<Settings>) => setDraft((d) => ({ ...d, ...p }));

  const save = () => {
    update({
      baseUrl: draft.baseUrl.trim() || DEFAULT_SETTINGS.baseUrl,
      apiKey: draft.apiKey.trim() || "ollama",
      model: draft.model.trim(),
      system: draft.system,
      temperature: clamp(draft.temperature, 0, 2, DEFAULT_SETTINGS.temperature),
      contextTokens: Math.max(512, Math.round(draft.contextTokens || DEFAULT_SETTINGS.contextTokens)),
      maxTokens: Math.max(0, Math.round(draft.maxTokens || 0)),
      responseStyle: draft.responseStyle,
      theme: draft.theme,
      keepAlive: draft.keepAlive.trim() || DEFAULT_SETTINGS.keepAlive,
      toolsEnabled: draft.toolsEnabled,
      ragEnabled: draft.ragEnabled,
      embeddingModel: draft.embeddingModel.trim() || DEFAULT_SETTINGS.embeddingModel,
      compareModel: draft.compareModel,
      imageBackend: draft.imageBackend === "local" ? "local" : "filter",
      imageEndpoint: draft.imageEndpoint.trim() || DEFAULT_SETTINGS.imageEndpoint,
      imageModel: draft.imageModel.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-md" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="설정"
        className="fade-up relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] border border-line/80 bg-surface shadow-[0_40px_120px_-30px_rgba(0,0,0,0.55)]"
      >
        <div className="flex items-center gap-3 px-6 pb-4 pt-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line/80 bg-canvas/60">
            <BrandMark className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em]">설정</h2>
            <p className="mt-0.5 text-[11px] text-muted">모델 연결 · 도구 · 화면 환경설정</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mx-4 mb-1 flex shrink-0 gap-1 overflow-x-auto rounded-xl bg-surface-2/60 p-1">
          {(
            [
              ["general", "일반"],
              ["knowledge", "도구·지식"],
              ["models", "모델 관리"],
              ["memory", "메모리"],
              ["routing", "라우팅"],
              ["notifications", "알림·봇"],
              ["safety", "안전·로그"],
              ["usage", "사용량"],
              ["backup", "백업"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-[12.5px] transition-all ${
                tab === id
                  ? "bg-surface font-medium text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6">
          {tab === "general" ? (
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted">빠른 설정</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      title={p.note}
                      onClick={() =>
                        patch({
                          baseUrl: p.baseUrl,
                          apiKey: p.apiKey || draft.apiKey,
                          model: p.model || (p.baseUrl.includes("11434") || p.baseUrl.includes("8080") ? "" : draft.model),
                        })
                      }
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${
                        draft.baseUrl === p.baseUrl
                          ? "border-accent bg-accent/10 text-ink"
                          : "border-line hover:bg-surface-2"
                      }`}
                    >
                      <span className="block font-medium">{p.name}</span>
                      <span className="clamp-2 mt-0.5 block text-[10px] leading-snug text-muted">{p.note}</span>
                    </button>
                  ))}
                </div>
              </div>

              <Field label="서버 주소 (Base URL)" hint="OpenAI 호환 서버의 /v1 주소. 로컬 Ollama는 기본값 그대로.">
                <input
                  type="text"
                  value={draft.baseUrl}
                  onChange={(e) => set("baseUrl", e.target.value)}
                  placeholder={DEFAULT_SETTINGS.baseUrl}
                  spellCheck={false}
                  className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                />
              </Field>

              <Field label="API 키" hint="로컬 Ollama·MLX는 아무 값이나 넣으면 됩니다. 클라우드 API는 발급받은 키를 넣으세요.">
                <input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => set("apiKey", e.target.value)}
                  placeholder="ollama"
                  autoComplete="off"
                  className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                />
              </Field>

              <Field label="모델 이름" hint="서버에 있는 모델 이름. 비워두면 모델 목록에서 첫 번째 모델을 자동으로 고릅니다. Claude 구독(Claude Code)에 로그인되어 있으면 Claude 모델도 모델 목록에 자동으로 추가됩니다.">
                <input
                  type="text"
                  value={draft.model}
                  onChange={(e) => set("model", e.target.value)}
                  placeholder="예: qwen3:32b, deepseek-chat"
                  spellCheck={false}
                  className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                />
              </Field>

              <Field label={`창의성 (temperature) — ${draft.temperature.toFixed(1)}`} hint="낮을수록(0.0) 일관되고 정확하게, 높을수록(1.5) 다양하고 창의적으로 답합니다.">
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={draft.temperature}
                  onChange={(e) => set("temperature", Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="대화 기억 한도 (토큰)"
                  hint="이 토큰을 넘으면 오래된 메시지를 생략해 보냅니다. (Ollama 기본 컨텍스트 32,768 토큰)"
                >
                  <input
                    type="number"
                    min={512}
                    step={512}
                    value={draft.contextTokens}
                    onChange={(e) => set("contextTokens", Number(e.target.value))}
                    className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                  />
                </Field>
                <Field label="최대 답변 토큰" hint="한 번의 답변 길이 제한. 0 = 제한 없음. 너무 길게 나올 때 줄이세요.">
                  <input
                    type="number"
                    min={0}
                    step={256}
                    value={draft.maxTokens}
                    onChange={(e) => set("maxTokens", Number(e.target.value))}
                    className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="응답 스타일" hint="시스템 프롬프트 끝에 붙는 지시문이 달라집니다.">
                  <select
                    value={draft.responseStyle}
                    onChange={(e) => set("responseStyle", e.target.value as Settings["responseStyle"])}
                    className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                  >
                    {RESPONSE_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="테마" hint="시스템 = 컴퓨터 설정을 따릅니다.">
                  <select
                    value={draft.theme}
                    onChange={(e) => set("theme", e.target.value as Settings["theme"])}
                    className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                  >
                    <option value="system">시스템 설정</option>
                    <option value="light">라이트</option>
                    <option value="dark">다크</option>
                  </select>
                </Field>
              </div>

              <Field
                label="모델 유지 시간 (keep_alive)"
                hint="Ollama가 모델을 메모리에 유지하는 시간입니다. 5m, 30m, -1(계속 유지). 큰 모델은 다시 로딩하는 데 시간이 걸립니다."
              >
                <input
                  type="text"
                  value={draft.keepAlive}
                  onChange={(e) => set("keepAlive", e.target.value)}
                  placeholder="5m"
                  spellCheck={false}
                  className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                />
              </Field>

              <Field label="시스템 프롬프트" hint="AI의 역할과 말투를 지정합니다. 새 대화부터 적용됩니다.">
                <textarea
                  value={draft.system}
                  onChange={(e) => set("system", e.target.value)}
                  rows={3}
                  className="w-full resize-y rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] leading-relaxed outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
                />
              </Field>

              <p className="text-[11px] leading-relaxed text-muted">
                설정은 이 브라우저(localStorage)에만 저장됩니다. API 키는 서버를 거쳐 모델 서버로 전달되며, 외부로
                전송되지 않습니다.
              </p>
            </div>
          ) : tab === "knowledge" ? (
            <>
              <KnowledgePanel draft={draft} onPatch={patch} />
              <ImagePanel draft={draft} onPatch={patch} />
            </>
          ) : tab === "models" ? (
            <ModelManager models={models} onRefresh={onRefreshModels} />
          ) : tab === "memory" ? (
            <MemoryPanel activeSessionId={activeSessionId} workingDir={workingDir} />
          ) : tab === "routing" ? (
            <RoutingPanel models={models} />
          ) : tab === "notifications" ? (
            <NotificationsPanel models={models} />
          ) : tab === "safety" ? (
            <SafetyPanel />
          ) : tab === "usage" ? (
            <UsagePanel />
          ) : (
            <BackupPanel />
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line/70 bg-canvas/40 px-6 py-4">
          <button
            type="button"
            onClick={() => setDraft({ ...DEFAULT_SETTINGS })}
            className="rounded-xl px-3 py-1.5 text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            초기값으로
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-line/80 px-4 py-2 text-[13px] transition-colors hover:bg-surface-2"
            >
              취소
            </button>
            <button
              type="button"
              onClick={save}
              className="rounded-xl bg-ink px-4 py-2 text-[13px] font-medium text-canvas transition-opacity hover:opacity-90"
            >
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function ImagePanel({
  draft,
  onPatch,
}: {
  draft: Settings;
  onPatch: (patch: Partial<Settings>) => void;
}) {
  return (
    <div className="mt-6 rounded-2xl border border-line/80 bg-canvas/60 p-4">
      <p className="text-[13px] font-semibold">이미지 편집 (사진 보정)</p>
      <p className="mt-1 text-[11px] leading-relaxed text-muted">
        채팅에 사진을 첨부하고 &ldquo;터프하게 보정해줘&rdquo;처럼 요청하면 AI가 <code>edit_image</code> 도구로
        보정한 이미지를 만들어 답변에 넣어줍니다. 이미지를 직접 보지 못하는 모델(<code>qwen4-hermes</code> 등)은
        설치된 이미지 인식 모델(<code>qwen3-vl:8b</code>)이 사진을 대신 읽어 내용을 설명해 줍니다.
      </p>
      <div className="mt-3 space-y-3">
        <Field label="편집 엔진">
          <select
            value={draft.imageBackend}
            onChange={(e) => onPatch({ imageBackend: e.target.value as Settings["imageBackend"] })}
            className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
          >
            <option value="filter">필터 (Pillow · 기본, GPU 불필요)</option>
            <option value="local">로컬 이미지 모델 (OpenAI 호환 /images/edits)</option>
          </select>
        </Field>
        {draft.imageBackend === "local" ? (
          <>
            <Field
              label="로컬 이미지 서버 주소"
              hint="POST /images/edits 를 지원하는 로컬 서버 주소. 예: http://localhost:8081/v1 — 실패하면 필터로 자동 대체합니다."
            >
              <input
                value={draft.imageEndpoint}
                onChange={(e) => onPatch({ imageEndpoint: e.target.value })}
                placeholder="http://localhost:8081/v1"
                className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
              />
            </Field>
            <Field label="이미지 모델 이름" hint="로컬 이미지 서버에 보낼 model 값입니다. 비워도 됩니다.">
              <input
                value={draft.imageModel}
                onChange={(e) => onPatch({ imageModel: e.target.value })}
                placeholder="image-edit"
                className="w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[13px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10"
              />
            </Field>
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-muted">
            프리셋: tough · dramatic · vivid · warm · cool · bw · vintage · soft · clean, 세부 조정: 대비·채도·선명도·밝기·따뜻함·비네트·그레인·페이드·흑백. Pillow 설치는{" "}
            <code>npm run setup:python</code>.
          </p>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[11px] leading-relaxed text-muted">{hint}</span> : null}
    </label>
  );
}
