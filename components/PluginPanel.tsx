"use client";

import { useCallback, useEffect, useState } from "react";
import { PlusIcon, RefreshIcon, TrashIcon } from "./icons";

type PluginItem = {
  id: string;
  name: string;
  slug: string;
  command: string;
  args: string[];
  envKeys: string[];
  enabled: boolean;
  toolCount: number;
  tools: { name: string; description: string }[];
  error: string | null;
};

export default function PluginPanel() {
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [env, setEnv] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/plugins", { cache: "no-store" });
      const data = (await res.json()) as { plugins?: PluginItem[]; error?: string };
      if (!res.ok) throw new Error(data.error || "플러그인 목록을 불러오지 못했습니다.");
      setPlugins(data.plugins ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "플러그인 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const addPlugin = async () => {
    if (!command.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, command, args, env }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "플러그인을 추가하지 못했습니다.");
      setName("");
      setCommand("");
      setArgs("");
      setEnv("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "플러그인을 추가하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const togglePlugin = async (plugin: PluginItem) => {
    setBusyId(plugin.id);
    setError(null);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !plugin.enabled }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "플러그인을 수정하지 못했습니다.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "플러그인을 수정하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  };

  const removePlugin = async (plugin: PluginItem) => {
    if (!window.confirm(`"${plugin.name}" 플러그인을 삭제할까요?`)) return;
    setBusyId(plugin.id);
    setError(null);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "플러그인을 삭제하지 못했습니다.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "플러그인을 삭제하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold">플러그인 (로컬 MCP 서버)</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
            켠 MCP 서버의 도구가 모든 모델의 도구 목록에 자동으로 추가됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          title="플러그인 새로고침"
          aria-label="플러그인 새로고침"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line/80 bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <RefreshIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error ? <p className="mb-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">{error}</p> : null}

      {loading && plugins.length === 0 ? (
        <p className="mb-2 px-1 py-2 text-center text-[11px] text-muted">MCP 서버 확인 중…</p>
      ) : plugins.length === 0 ? (
        <p className="mb-2 rounded-xl border border-dashed border-line/80 px-3 py-3 text-[11px] leading-relaxed text-muted">
          등록된 플러그인이 없습니다. 아래에 로컬 MCP(stdio) 서버 명령을 추가하세요.
        </p>
      ) : (
        <ul className="mb-3 max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
          {plugins.map((p) => {
            const busy = busyId === p.id;
            return (
              <li key={p.id} className="rounded-xl border border-line/80 bg-canvas/60 px-2.5 py-2">
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    disabled={busy}
                    onChange={() => void togglePlugin(p)}
                    aria-label={`${p.name} 플러그인 사용`}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{p.name}</span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] ${
                          p.enabled
                            ? p.error
                              ? "bg-danger/10 text-danger"
                              : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "bg-surface-2 text-muted"
                        }`}
                      >
                        {p.enabled ? (p.error ? "오류" : `도구 ${p.toolCount}개`) : "꺼짐"}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted" title={[p.command, ...p.args].join(" ")}>
                      {[p.command, ...p.args].join(" ")}
                    </p>
                    {p.enabled && p.error ? (
                      <p className="mt-1 break-words text-[10.5px] leading-relaxed text-danger">{p.error}</p>
                    ) : p.enabled && p.toolCount > 0 ? (
                      <p className="mt-1 break-words text-[10.5px] leading-relaxed text-muted" title={p.tools.map((t) => `${t.name}: ${t.description}`).join("\n")}>
                        {p.tools.slice(0, 5).map((t) => t.name).join(", ")}
                        {p.toolCount > 5 ? ` 외 ${p.toolCount - 5}개` : ""}
                      </p>
                    ) : null}
                    {p.envKeys.length > 0 ? (
                      <p className="mt-0.5 truncate text-[10px] text-muted/80">환경변수: {p.envKeys.join(", ")}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    title="플러그인 삭제"
                    aria-label={`${p.name} 플러그인 삭제`}
                    disabled={busy}
                    onClick={() => void removePlugin(p)}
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

      <div className="rounded-xl border border-line/80 bg-canvas/60 p-2.5">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium">
          <PlusIcon className="h-3.5 w-3.5 text-muted" />
          로컬 MCP 서버 추가
        </p>
        <div className="space-y-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="이름 (선택 · 예: 파일시스템)"
            aria-label="MCP 이름"
            className="h-8 w-full rounded-lg border border-line/80 bg-surface px-2.5 text-xs outline-none placeholder:text-muted/70 focus:border-accent/40"
          />
          <input
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="명령 * (예: npx, uvx, /usr/local/bin/node)"
            aria-label="MCP 명령"
            className="h-8 w-full rounded-lg border border-line/80 bg-surface px-2.5 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted/70 focus:border-accent/40"
          />
          <input
            value={args}
            onChange={(e) => setArgs(e.target.value)}
            placeholder="인자 (예: -y @modelcontextprotocol/server-filesystem /tmp)"
            aria-label="MCP 인자"
            className="h-8 w-full rounded-lg border border-line/80 bg-surface px-2.5 font-mono text-[11px] outline-none placeholder:font-sans placeholder:text-muted/70 focus:border-accent/40"
          />
          <textarea
            value={env}
            onChange={(e) => setEnv(e.target.value)}
            rows={2}
            placeholder="환경변수 (선택 · 한 줄에 KEY=VALUE)"
            aria-label="MCP 환경변수"
            className="w-full resize-none rounded-lg border border-line/80 bg-surface px-2.5 py-2 font-mono text-[11px] outline-none placeholder:font-sans placeholder:text-muted/70 focus:border-accent/40"
          />
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <p className="text-[10px] leading-tight text-muted">stdio MCP · 명령은 이 컴퓨터에서 실행됩니다.</p>
            <button
              type="button"
              onClick={() => void addPlugin()}
              disabled={!command.trim() || saving}
              className="shrink-0 rounded-lg bg-ink px-2.5 py-1.5 text-[11px] font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {saving ? "추가 중…" : "MCP 서버 추가"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
