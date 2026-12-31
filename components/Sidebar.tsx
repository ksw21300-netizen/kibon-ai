"use client";

import { useEffect, useRef, useState } from "react";
import type { SessionInfo } from "@/lib/types";
import { GearIcon, PlusIcon, SearchIcon, SparkIcon, TrashIcon, XIcon } from "./icons";

type SearchResult = { session: SessionInfo; snippet: string };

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
      {open ? <div onClick={onClose} className="fixed inset-0 z-30 bg-black/30 md:hidden" aria-hidden /> : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col border-r border-line bg-surface transition-transform duration-200 md:static md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 px-4 pb-2 pt-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-ink">
            <SparkIcon className="h-4 w-4" />
          </div>
          <span className="flex-1 text-[15px] font-semibold tracking-tight">Kibon Chat</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="사이드바 닫기"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink md:hidden"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 pt-2">
          <button
            type="button"
            onClick={onNew}
            className="flex w-full items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm font-medium transition-colors hover:border-accent/50 hover:bg-surface-2"
          >
            <PlusIcon className="h-4 w-4" />
            새 대화
          </button>
        </div>

        <div className="px-3 pt-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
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
              className="h-9 w-full rounded-lg border border-line bg-canvas pl-8 pr-7 text-[13px] outline-none placeholder:text-muted focus:border-accent/60"
            />
            {query ? (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex-1 overflow-y-auto px-2 pb-2">
          {searchingNow ? (
            <div className="flex flex-col gap-0.5">
              {searching ? <p className="px-2 py-2 text-xs text-muted">검색 중…</p> : null}
              {!searching && results.length === 0 ? (
                <p className="px-2 py-2 text-xs text-muted">검색 결과가 없습니다.</p>
              ) : null}
              {results.map((r) => (
                <button
                  key={r.session.id}
                  type="button"
                  onClick={() => {
                    onSelect(r.session.id);
                  }}
                  title={r.snippet}
                  className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                    r.session.id === activeId ? "bg-surface-2" : "hover:bg-surface-2"
                  }`}
                >
                  <span className="block truncate text-[13px] font-medium">{r.session.title}</span>
                  <span className="clamp-2 mt-0.5 block text-[11px] leading-relaxed text-muted">{r.snippet}</span>
                </button>
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted">아직 대화가 없습니다.</p>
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
                        className="w-full rounded-lg border border-accent/60 bg-canvas px-2.5 py-2 text-[13px] outline-none"
                      />
                    </li>
                  );
                }
                return (
                  <li key={s.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onSelect(s.id)}
                      onDoubleClick={() => {
                        setEditingId(s.id);
                        setEditTitle(s.title);
                      }}
                      title={`${s.title} (더블클릭: 이름 변경)`}
                      className={`w-full truncate rounded-lg py-2 pl-3 pr-9 text-left text-[13px] transition-colors ${
                        active
                          ? "bg-surface-2 font-medium text-ink"
                          : "text-muted hover:bg-surface-2 hover:text-ink"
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
                      className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted opacity-0 transition-all hover:bg-line hover:text-danger focus:opacity-100 group-hover:opacity-100"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-line p-3">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="설정 열기"
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-surface-2"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${connected ? "bg-emerald-500" : "bg-danger"}`}
              aria-hidden
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium">{hostOf(baseUrl)}</span>
              <span className="block text-[11px] text-muted">
                {connected ? `모델 ${modelCount}개 연결됨` : "연결 안 됨"}
              </span>
            </span>
            <GearIcon className="h-4 w-4 shrink-0 text-muted" />
          </button>
        </div>
      </aside>
    </>
  );
}
