"use client";

import { useEffect, useRef, useState } from "react";
import type { SessionInfo } from "@/lib/types";
import { GearIcon, PlusIcon, SearchIcon, TrashIcon, XIcon } from "./icons";
import { BrandMark } from "./Brand";

type SearchResult = { session: SessionInfo; snippet: string; semantic?: boolean; similarity?: number; match?: string };

type Props = {
  sessions: SessionInfo[];
  activeId: string | null;
  open: boolean;
  baseUrl: string;
  modelCount: number;
  connected: boolean;
  searchSignal: number;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRenamed: (session: SessionInfo) => void;
  onOpenSettings: () => void;
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function Sidebar({
  sessions,
  activeId,
  open,
  baseUrl,
  modelCount,
  connected,
  searchSignal,
  onClose,
  onSelect,
  onNew,
  onDelete,
  onRenamed,
  onOpenSettings,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // Focus the search box when Cmd/Ctrl+K is pressed (searchSignal increments)
  useEffect(() => {
    if (searchSignal > 0) searchRef.current?.focus();
  }, [searchSignal]);

  // Debounced search over titles and message contents
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setSearching(true);
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => res.json())
        .then((data: { results?: SearchResult[] }) => {
          if (!cancelled) setResults(data.results ?? []);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const commitRename = async (session: SessionInfo) => {
    const title = editTitle.trim();
    setEditingId(null);
    if (!title || title === session.title) return;
    try {
      const res = await fetch(`/api/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = (await res.json()) as { session?: SessionInfo };
      if (res.ok && data.session) onRenamed(data.session);
    } catch {
      // ignore
    }
  };

  const searchingNow = query.trim().length > 0;

  return (
    <>
      {open ? (
        <div onClick={onClose} className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm md:hidden" aria-hidden />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[286px] shrink-0 flex-col border-r border-line/80 bg-surface/95 backdrop-blur-xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-3 px-4 pb-4 pt-5">
          <BrandMark className="h-8 w-8" alt="Kibon Chat" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold tracking-[-0.03em]">Kibon Chat</span>
              <span className="rounded-full border border-line px-1.5 py-px text-[8.5px] font-medium uppercase tracking-[0.14em] text-muted">
                Local
              </span>
            </div>
            <p className="mt-0.5 text-[9.5px] font-medium uppercase tracking-[0.2em] text-muted/75">Nabis AI</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="사이드바 닫기"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink md:hidden"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3">
          <button
            type="button"
            onClick={onNew}
            className="flex w-full items-center gap-2.5 rounded-xl bg-ink px-3.5 py-2.5 text-sm font-medium text-canvas shadow-[0_12px_28px_-16px_var(--ink)] transition-all hover:opacity-90 active:scale-[0.99]"
          >
            <PlusIcon className="h-4 w-4" />
            새 대화
          </button>
        </div>

        <div className="px-3 pt-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  searchRef.current?.blur();
                }
              }}
              placeholder="대화 검색 (⌘K)"
              className="h-9 w-full rounded-xl border border-line/80 bg-canvas/60 pl-9 pr-12 text-[13px] outline-none transition-colors placeholder:text-muted/80 focus:border-ink/20 focus:bg-surface"
            />
            {query ? (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[10px] text-muted/80">
                ⌘K
              </kbd>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-5 pb-1.5 pt-5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">대화</span>
          {sessions.length > 0 ? (
            <span className="font-mono text-[10px] text-muted/70">{sessions.length}</span>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2">
          {searchingNow ? (
            <div className="flex flex-col gap-0.5">
              {searching ? <p className="px-3 py-2 text-xs text-muted">검색 중…</p> : null}
              {!searching && results.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted">검색 결과가 없습니다.</p>
              ) : null}
              {results.map((r) => (
                <button
                  key={r.session.id}
                  type="button"
                  onClick={() => {
                    onSelect(r.session.id);
                  }}
                  title={r.snippet}
                  className={`w-full rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                    r.session.id === activeId ? "bg-surface-2 font-medium" : "hover:bg-surface-2/70"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{r.session.title}</span>
                    {r.semantic ? (
                      <span className="shrink-0 rounded-md border border-accent/25 bg-accent/[0.07] px-1.5 py-0.5 text-[9px] font-medium text-accent">
                        의미 {Math.round((r.similarity ?? 0) * 100)}%
                      </span>
                    ) : null}
                  </span>
                  <span className="clamp-2 mt-0.5 block text-[11px] leading-relaxed text-muted">{r.snippet}</span>
                </button>
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <p className="px-3 py-2 text-xs leading-relaxed text-muted">아직 대화가 없습니다.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {sessions.map((s) => {
                const active = s.id === activeId;
                if (editingId === s.id) {
                  return (
                    <li key={s.id} className="px-1">
                      <input
                        autoFocus
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => void commitRename(s)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void commitRename(s);
                          } else if (e.key === "Escape") {
                            setEditingId(null);
                          }
                        }}
                        className="w-full rounded-xl border border-accent/50 bg-surface px-2.5 py-2 text-[13px] outline-none ring-2 ring-accent/10"
                      />
                    </li>
                  );
                }
                return (
                  <li key={s.id} className="group relative">
                    {active ? (
                      <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" aria-hidden />
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onSelect(s.id)}
                      onDoubleClick={() => {
                        setEditingId(s.id);
                        setEditTitle(s.title);
                      }}
                      title={`${s.title} (더블클릭: 이름 변경)`}
                      className={`w-full truncate rounded-xl py-2.5 pl-3.5 pr-9 text-left text-[13px] transition-all ${
                        active
                          ? "bg-surface-2/90 font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)]"
                          : "text-muted hover:bg-surface-2/70 hover:text-ink"
                      }`}
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      title="대화 삭제"
                      aria-label={`${s.title} 삭제`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(s.id);
                      }}
                      className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted opacity-0 transition-all hover:bg-surface hover:text-danger focus:opacity-100 group-hover:opacity-100"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-line/80 p-3">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="설정 열기"
            className="group flex w-full items-center gap-3 rounded-2xl border border-line/80 bg-canvas/50 px-3 py-2.5 text-left transition-all hover:border-line hover:bg-surface-2/70"
          >
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
              {connected ? (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-40" />
              ) : null}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-danger"}`} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium">{hostOf(baseUrl)}</span>
              <span className="mt-0.5 block text-[11px] text-muted">
                {connected ? `모델 ${modelCount}개 사용 가능` : "연결 안 됨"}
              </span>
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors group-hover:bg-surface group-hover:text-ink">
              <GearIcon className="h-4 w-4 shrink-0" />
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
