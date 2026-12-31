"use client";

import { AUTO_MODEL_ID, modelDisplayName, type ModelInfo } from "@/lib/types";
import { ChevronDownIcon, RefreshIcon } from "./icons";

type Props = {
  models: ModelInfo[];
  value: string;
  loading: boolean;
  compact?: boolean;
  onChange: (model: string) => void;
  onRefresh: () => void;
};

export function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb.toFixed(1)}GB`;
  return `${Math.round(bytes / 1_000_000)}MB`;
}

export default function ModelSelect({ models, value, loading, compact = false, onChange, onRefresh }: Props) {
  const hasValue = value === AUTO_MODEL_ID || (value && models.some((m) => m.id === value));
  const showValue = value && !hasValue;
  const claudeModels = models.filter((m) => m.provider === "claude");
  const codexModels = models.filter((m) => m.provider === "codex");
  const hermesModels = models.filter((m) => m.provider === "hermes");
  const otherModels = models.filter(
    (m) => m.provider !== "claude" && m.provider !== "codex" && m.provider !== "hermes",
  );
  const hasSubscription = claudeModels.length > 0 || codexModels.length > 0 || hermesModels.length > 0;

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative">
        <select
          aria-label="모델 선택"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={loading}
          className={`h-9 appearance-none truncate rounded-xl border border-line/80 bg-surface/80 py-1.5 pl-3 pr-8 text-[13px] font-medium shadow-sm outline-none transition-all hover:border-line hover:bg-surface focus:border-accent/50 disabled:opacity-60 ${compact ? "max-w-[110px] sm:max-w-[175px]" : "max-w-[140px] sm:max-w-[300px]"}`}
        >
          {!value ? <option value="">{loading ? "불러오는 중…" : "모델 선택"}</option> : null}
          <option value={AUTO_MODEL_ID}>✨ {modelDisplayName(AUTO_MODEL_ID)}</option>
          {showValue ? <option value={value}>{modelDisplayName(value)}</option> : null}
          {claudeModels.length > 0 ? (
            <optgroup label="Claude 구독 (Claude Code)">
              {claudeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label ?? modelDisplayName(m.id)}
                </option>
              ))}
            </optgroup>
          ) : null}
          {codexModels.length > 0 ? (
            <optgroup label="ChatGPT Codex (Codex CLI)">
              {codexModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label ?? modelDisplayName(m.id)}
                </option>
              ))}
            </optgroup>
          ) : null}
          {hermesModels.length > 0 ? (
            <optgroup label="Hermes Agent (로컬 에이전트)">
              {hermesModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label ?? modelDisplayName(m.id)}
                </option>
              ))}
            </optgroup>
          ) : null}
          {otherModels.length > 0 ? (
            <optgroup label={hasSubscription ? "로컬 · 기타 모델" : "모델"}>
              {otherModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {modelDisplayName(m.id)}
                  {m.size ? ` · ${formatBytes(m.size)}` : ""}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      </div>
      <button
        type="button"
        onClick={onRefresh}
        title="모델 목록 새로고침"
        aria-label="모델 목록 새로고침"
        className="hidden h-9 w-9 items-center justify-center rounded-xl border border-line/80 bg-surface/80 text-muted shadow-sm transition-all hover:border-line hover:bg-surface hover:text-ink sm:flex"
      >
        <RefreshIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
      </button>
    </div>
  );
}
