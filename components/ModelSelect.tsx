"use client";

import type { ModelInfo } from "@/lib/types";
import { ChevronDownIcon, RefreshIcon } from "./icons";

type Props = {
  models: ModelInfo[];
  value: string;
  loading: boolean;
  onChange: (model: string) => void;
  onRefresh: () => void;
};

export function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb.toFixed(1)}GB`;
  return `${Math.round(bytes / 1_000_000)}MB`;
}

export default function ModelSelect({ models, value, loading, onChange, onRefresh }: Props) {
  const hasValue = value && models.some((m) => m.id === value);
  const showValue = value && !hasValue;

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative">
        <select
          aria-label="모델 선택"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={loading}
          className="h-9 max-w-[220px] appearance-none truncate rounded-lg border border-line bg-surface py-1.5 pl-3 pr-8 text-sm font-medium outline-none transition-colors hover:border-accent/50 focus:border-accent/60 disabled:opacity-60 sm:max-w-[300px]"
        >
          {!value ? <option value="">{loading ? "불러오는 중…" : "모델 선택"}</option> : null}
          {showValue ? <option value={value}>{value}</option> : null}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
              {m.size ? ` · ${formatBytes(m.size)}` : ""}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      </div>
      <button
        type="button"
        onClick={onRefresh}
        title="모델 목록 새로고침"
        aria-label="모델 목록 새로고침"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:border-accent/50 hover:text-ink"
      >
        <RefreshIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
      </button>
    </div>
  );
}
