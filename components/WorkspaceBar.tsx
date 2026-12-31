"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DiffIcon, FolderIcon, FolderOpenIcon, RefreshIcon, XIcon } from "./icons";

type BrowseEntry = { name: string; path: string; isGit?: boolean };
type BrowseData = {
  path: string;
  parent: string | null;
  entries: BrowseEntry[];
  isGit: boolean;
  hasAgentsMd?: boolean;
};
type DiffFile = { path: string; status: string; code: string; untracked?: boolean };
type DiffData = {
  dir: string;
  isGit: boolean;
  branch: string | null;
  files: DiffFile[];
  diff: string;
  truncated?: boolean;
  hasAgentsMd?: boolean;
  error?: string;
};

type Props = {
  workingDir: string | null;
  refreshKey: number;
  onChange: (dir: string | null) => void;
  onOpenFile?: (path: string) => void;
};

function baseName(p: string): string {
  const parts = p.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

export default function WorkspaceBar({ workingDir, refreshKey, onChange, onOpenFile }: Props) {
  const [summary, setSummary] = useState<DiffData | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [browse, setBrowse] = useState<BrowseData | null>(null);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [manualPath, setManualPath] = useState("");
  const [diffOpen, setDiffOpen] = useState(false);
  const [diff, setDiff] = useState<DiffData | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const browseSeq = useRef(0);

  const loadSummary = useCallback(async (dir: string) => {
    setSummaryLoading(true);
    try {
      const res = await fetch(`/api/workspace/diff?dir=${encodeURIComponent(dir)}&summary=1`, { cache: "no-store" });
      const data = (await res.json()) as DiffData;
      if (res.ok) setSummary(data);
      else setSummary(null);
    } catch {
      setSummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!workingDir) return;
    const timer = window.setTimeout(() => void loadSummary(workingDir), 0);
    return () => window.clearTimeout(timer);
  }, [workingDir, refreshKey, loadSummary]);

  const loadBrowse = useCallback(async (path?: string) => {
    const seq = ++browseSeq.current;
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const q = path ? `?path=${encodeURIComponent(path)}` : "";
      const res = await fetch(`/api/workspace${q}`, { cache: "no-store" });
      const data = (await res.json()) as BrowseData & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "폴더를 읽지 못했습니다.");
      if (seq !== browseSeq.current) return;
      setBrowse(data);
      setManualPath(data.path);
    } catch (error) {
      if (seq !== browseSeq.current) return;
      setBrowseError(error instanceof Error ? error.message : "폴더를 읽지 못했습니다.");
    } finally {
      if (seq === browseSeq.current) setBrowseLoading(false);
    }
  }, []);

  const openPicker = () => {
    setPickerOpen(true);
    void loadBrowse(workingDir ?? undefined);
  };

  const loadDiff = useCallback(async (dir: string) => {
    setDiffLoading(true);
    setDiffError(null);
    try {
      const res = await fetch(`/api/workspace/diff?dir=${encodeURIComponent(dir)}`, { cache: "no-store" });
      const data = (await res.json()) as DiffData & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "변경사항을 불러오지 못했습니다.");
      setDiff(data);
      setSummary(data);
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : "변경사항을 불러오지 못했습니다.");
    } finally {
      setDiffLoading(false);
    }
  }, []);

  const openDiff = () => {
    if (!workingDir) return;
    setDiffOpen(true);
    setDiff(null);
    void loadDiff(workingDir);
  };

  const currentSummary = workingDir && summary?.dir === workingDir ? summary : null;
  const files = currentSummary?.files ?? [];
  const hasAgents = currentSummary?.hasAgentsMd ?? false;

  return (
    <>
      <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-line/60 bg-canvas/50 px-3 py-1.5 text-[11px] sm:px-6">
        {workingDir ? (
          <>
            <FolderOpenIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
            <button
              type="button"
              onClick={openPicker}
              title={`작업 폴더: ${workingDir}`}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span className="truncate font-medium text-ink">{baseName(workingDir)}</span>
              <span className="hidden truncate font-mono text-[10px] text-muted sm:inline">{workingDir}</span>
            </button>
            {hasAgents ? (
              <span className="hidden shrink-0 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-600 sm:inline dark:text-emerald-400">
                AGENTS.md 적용
              </span>
            ) : null}
            {currentSummary?.isGit ? (
              <button
                type="button"
                onClick={openDiff}
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] transition-colors ${
                  files.length > 0
                    ? "border-accent/30 bg-accent/10 text-accent"
                    : "border-line/80 bg-surface/70 text-muted hover:text-ink"
                }`}
              >
                <DiffIcon className="h-3 w-3" />
                {files.length > 0 ? `변경 ${files.length}` : " Diff"}
              </button>
            ) : (
              <span className="hidden shrink-0 text-[10px] text-muted sm:inline">git 아님</span>
            )}
            <button
              type="button"
              onClick={() => void loadSummary(workingDir)}
              title="변경 파일 새로고침"
              aria-label="작업 폴더 변경 새로고침"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
            >
              <RefreshIcon className={`h-3 w-3 ${summaryLoading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={openPicker}
              title="작업 폴더 변경"
              aria-label="작업 폴더 변경"
              className="hidden h-6 items-center gap-1 rounded-lg px-1.5 text-[10.5px] text-muted hover:bg-surface-2 hover:text-ink sm:flex"
            >
              <FolderIcon className="h-3 w-3" />
              변경
            </button>
            <button
              type="button"
              onClick={() => onChange(null)}
              title="작업 폴더 해제"
              aria-label="작업 폴더 해제"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"
            >
              <XIcon className="h-3 w-3" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={openPicker}
            className="flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <FolderIcon className="h-3.5 w-3.5" />
            작업 폴더 선택
            <span className="hidden text-[10px] text-muted/75 sm:inline">· AGENTS.md 자동 적용 · 변경 diff 확인</span>
          </button>
        )}
      </div>

      {pickerOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setPickerOpen(false)} aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="작업 폴더 선택"
            className="fade-up relative z-10 flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-line/80 bg-surface shadow-[0_40px_120px_-30px_rgba(0,0,0,0.55)]"
          >
            <div className="flex items-center gap-2 border-b border-line/70 px-5 py-4">
              <FolderIcon className="h-4 w-4 text-accent" />
              <h3 className="flex-1 text-sm font-semibold">작업 폴더 선택</h3>
              <button
                type="button"
                onClick={() => loadBrowse()}
                className="rounded-lg px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-ink"
              >
                홈
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="폴더 선택 닫기"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="border-b border-line/70 px-5 py-3">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualPath.trim()) void loadBrowse(manualPath.trim());
                }}
              >
                <input
                  value={manualPath}
                  onChange={(e) => setManualPath(e.target.value)}
                  placeholder="/경로/또는 ~/폴더"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 font-mono text-[11.5px] outline-none focus:border-accent/50"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-line/80 px-3 py-2 text-xs hover:bg-surface-2"
                >
                  이동
                </button>
              </form>
              {browse ? (
                <div className="mt-2 flex items-center gap-2">
                  {browse.parent ? (
                    <button
                      type="button"
                      onClick={() => loadBrowse(browse.parent ?? undefined)}
                      className="rounded-lg border border-line/80 px-2 py-1 text-[10.5px] text-muted hover:bg-surface-2 hover:text-ink"
                    >
                      ↑ 상위 폴더
                    </button>
                  ) : null}
                  <span className="truncate font-mono text-[10.5px] text-muted" title={browse.path}>
                    {browse.path}
                  </span>
                  {browse.isGit ? (
                    <span className="shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-muted">git</span>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-2">
              {browseLoading ? <p className="px-2 py-4 text-xs text-muted">폴더 읽는 중…</p> : null}
              {browseError ? <p className="px-2 py-2 text-xs text-danger">{browseError}</p> : null}
              {browse && !browseLoading ? (
                browse.entries.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-muted">하위 폴더가 없습니다.</p>
                ) : (
                  <ul className="space-y-0.5">
                    {browse.entries.map((entry) => (
                      <li key={entry.path}>
                        <button
                          type="button"
                          onClick={() => void loadBrowse(entry.path)}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition-colors hover:bg-surface-2"
                        >
                          <FolderIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
                          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                          {entry.isGit ? (
                            <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-muted">git</span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line/70 bg-canvas/40 px-5 py-3">
              <p className="text-[10.5px] text-muted">
                선택한 폴더의 AGENTS.md가 자동으로 적용됩니다.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="rounded-xl border border-line/80 px-3 py-1.5 text-xs hover:bg-surface-2"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={!browse || browseLoading}
                  onClick={() => {
                    if (!browse) return;
                    onChange(browse.path);
                    setPickerOpen(false);
                  }}
                  className="rounded-xl bg-ink px-3.5 py-1.5 text-xs font-medium text-canvas hover:opacity-90 disabled:opacity-40"
                >
                  이 폴더 선택
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {diffOpen && workingDir ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setDiffOpen(false)} aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="변경사항 diff"
            className="fade-up relative z-10 flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-line/80 bg-surface shadow-[0_40px_120px_-30px_rgba(0,0,0,0.55)]"
          >
            <div className="flex items-center gap-2 border-b border-line/70 px-5 py-4">
              <DiffIcon className="h-4 w-4 text-accent" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold">변경사항</h3>
                <p className="truncate font-mono text-[10.5px] text-muted">{workingDir}</p>
              </div>
              {diff?.branch ? (
                <span className="rounded-lg border border-line/80 px-2 py-0.5 font-mono text-[10.5px] text-muted">
                  {diff.branch}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => void loadDiff(workingDir)}
                aria-label="diff 새로고침"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
              >
                <RefreshIcon className={`h-3.5 w-3.5 ${diffLoading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setDiffOpen(false)}
                aria-label="diff 닫기"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {diffLoading ? <p className="text-xs text-muted">diff 불러오는 중…</p> : null}
              {diffError ? <p className="text-xs text-danger">{diffError}</p> : null}
              {diff && !diffLoading ? (
                diff.isGit ? (
                  <div className="space-y-3">
                    {diff.files.length === 0 ? (
                      <p className="rounded-xl border border-line/70 bg-canvas/50 px-3 py-2.5 text-xs text-muted">
                        현재 작업 트리에 변경된 파일이 없습니다.
                      </p>
                    ) : (
                      <ul className="flex flex-wrap gap-1.5">
                        {diff.files.map((f) => {
                          const body = (
                            <>
                              <span
                                className={`font-semibold ${
                                  f.code.includes("D")
                                    ? "text-danger"
                                    : f.untracked
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-accent"
                                }`}
                              >
                                {f.status}
                              </span>
                              <span className="max-w-[260px] truncate" title={f.path}>
                                {f.path}
                              </span>
                            </>
                          );
                          const clickable = Boolean(onOpenFile) && !f.code.includes("D");
                          return (
                            <li key={`${f.code}:${f.path}`}>
                              {clickable ? (
                                <button
                                  type="button"
                                  title="파일 미리보기"
                                  onClick={() => {
                                    onOpenFile?.(f.path);
                                    setDiffOpen(false);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-line/80 bg-canvas/60 px-2 py-1 font-mono text-[10.5px] transition-colors hover:border-accent/40 hover:bg-accent/[0.06] hover:text-ink"
                                >
                                  {body}
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-lg border border-line/80 bg-canvas/60 px-2 py-1 font-mono text-[10.5px]">
                                  {body}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {diff.diff ? (
                      <pre className="max-h-[52vh] overflow-auto rounded-2xl border border-line/80 bg-canvas/70 p-3 font-mono text-[11px] leading-relaxed whitespace-pre">
                        {diff.diff}
                      </pre>
                    ) : diff.files.length > 0 ? (
                      <p className="text-[11px] text-muted">표시할 diff 텍스트가 없습니다 (바이너리/대용량 파일 등).</p>
                    ) : null}
                    {diff.truncated ? (
                      <p className="text-[10.5px] text-muted">diff가 길어 일부만 표시했습니다.</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="rounded-xl border border-line/70 bg-canvas/50 px-3 py-2.5 text-xs text-muted">
                    이 폴더는 git 저장소가 아닙니다. git init 후 변경사항을 확인할 수 있습니다.
                  </p>
                )
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
