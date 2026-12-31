"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Markdown from "./Markdown";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  FolderOpenIcon,
  ListIcon,
  PanelRightIcon,
  RefreshIcon,
  SearchIcon,
  SparkIcon,
  XIcon,
} from "./icons";

type TreeFile = { path: string; name: string; size: number };
type TreeResponse = {
  dir: string;
  files: TreeFile[];
  truncated: boolean;
};
type ChangedFile = { path: string; status: string; code: string; untracked?: boolean };
type PreviewFile = {
  dir: string;
  path: string;
  name: string;
  kind: "markdown" | "code" | "text" | "image" | "pdf" | "binary";
  language: string | null;
  size: number;
  mtime: string;
  text?: string;
  truncated?: boolean;
};

type Props = {
  dir: string | null;
  createdFiles: string[];
  selectedPath: string | null;
  refreshKey: number;
  onSelectPath: (path: string | null) => void;
  onClose: () => void;
};

const KIND_LABELS: Record<PreviewFile["kind"], string> = {
  markdown: "Markdown",
  code: "코드",
  text: "텍스트",
  image: "이미지",
  pdf: "PDF",
  binary: "파일",
};

function baseName(value: string): string {
  const parts = value.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? value;
}

function dirName(value: string): string {
  const index = value.lastIndexOf("/");
  return index > 0 ? value.slice(0, index) : "";
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} bytes`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function fileUrl(dir: string | null, path: string, raw = false, download = false): string {
  const params = new URLSearchParams();
  if (dir) params.set("dir", dir);
  params.set("path", path);
  if (raw) params.set("raw", "1");
  if (download) params.set("download", "1");
  return `/api/workspace/file?${params.toString()}`;
}

function resolveRelativePath(baseDir: string, target: string): string | null {
  const clean = target.split(/[?#]/)[0];
  if (!clean) return null;
  const parts = (baseDir ? baseDir.split("/") : []).concat(clean.split("/"));
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.length ? out.join("/") : null;
}

/** Rewrite relative Markdown images to the workspace raw-file endpoint. */
function rewriteMarkdownImages(content: string, dir: string | null, filePath: string): string {
  const baseDir = dirName(filePath);
  return content.replace(/(!\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (all, prefix, target, suffix) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(target)) return all;
    const resolved = resolveRelativePath(baseDir, target);
    if (!resolved) return all;
    const params = new URLSearchParams();
    if (dir) params.set("dir", dir);
    params.set("path", resolved);
    params.set("raw", "1");
    return `${prefix}/api/workspace/file?${params.toString()}${suffix}`;
  });
}

function fenceFor(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const max = runs.reduce((m, run) => Math.max(m, run.length), 0);
  return "`".repeat(Math.max(3, max + 1));
}

function IconAction({
  label,
  onClick,
  icon,
}: {
  label: string;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {icon}
    </button>
  );
}

function LinkIcon({ href, label, download, icon }: { href: string; label: string; download?: string; icon: ReactNode }) {
  return (
    <a
      href={href}
      target={download ? undefined : "_blank"}
      rel={download ? undefined : "noreferrer"}
      download={download}
      title={label}
      aria-label={label}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {icon}
    </a>
  );
}

function FileRow({
  path,
  meta,
  accent = false,
  onClick,
}: {
  path: string;
  meta?: ReactNode;
  accent?: boolean;
  onClick: () => void;
}) {
  const folder = dirName(path);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-surface-2 ${
        accent ? "bg-accent/[0.04]" : ""
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
          accent ? "border-accent/25 bg-accent/10 text-accent" : "border-line/70 bg-canvas/60 text-muted"
        }`}
      >
        <FileIcon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium text-ink">{baseName(path)}</span>
        <span className="block truncate font-mono text-[9.5px] text-muted">{folder || path}</span>
      </span>
      {meta}
    </button>
  );
}

export default function FilePanel({
  dir,
  createdFiles,
  selectedPath,
  refreshKey,
  onSelectPath,
  onClose,
}: Props) {
  const [tree, setTree] = useState<TreeResponse | null>(null);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [changed, setChanged] = useState<ChangedFile[]>([]);
  const [file, setFile] = useState<PreviewFile | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTreeLoading(true);
    setTreeError(null);
    const params = new URLSearchParams();
    if (dir) params.set("dir", dir);
    fetch(`/api/workspace/tree${params.toString() ? `?${params.toString()}` : ""}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as TreeResponse & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "파일 목록을 불러오지 못했습니다.");
        if (!cancelled) setTree(data);
      })
      .catch((e) => {
        if (!cancelled) setTreeError(e instanceof Error ? e.message : "파일 목록을 불러오지 못했습니다.");
      })
      .finally(() => {
        if (!cancelled) setTreeLoading(false);
      });

    if (dir) {
      fetch(`/api/workspace/diff?dir=${encodeURIComponent(dir)}&summary=1`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { files?: ChangedFile[] } | null) => {
          if (!cancelled) setChanged(data?.files ?? []);
        })
        .catch(() => {
          if (!cancelled) setChanged([]);
        });
    } else {
        setChanged([]);
    }
    return () => {
      cancelled = true;
    };
  }, [dir, refreshKey, reloadKey]);

  useEffect(() => {
    if (!selectedPath) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFile(null);
        setFileError(null);
        setFileLoading(false);
      return;
    }
    let cancelled = false;
    setFileLoading(true);
    setFileError(null);
    const params = new URLSearchParams();
    if (dir) params.set("dir", dir);
    params.set("path", selectedPath);
    fetch(`/api/workspace/file?${params.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as PreviewFile & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "파일을 불러오지 못했습니다.");
        return data;
      })
      .then((data) => {
        if (!cancelled) setFile(data);
      })
      .catch((e) => {
        if (!cancelled) {
          setFile(null);
          setFileError(e instanceof Error ? e.message : "파일을 불러오지 못했습니다.");
        }
      })
      .finally(() => {
        if (!cancelled) setFileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dir, selectedPath, refreshKey, reloadKey]);

  const created = useMemo(() => {
    const seen = new Set<string>();
    return createdFiles.filter((p) => {
      if (!p || seen.has(p)) return false;
      seen.add(p);
      return true;
    });
  }, [createdFiles]);
  const createdSet = useMemo(() => new Set(created), [created]);

  const filteredFiles = useMemo(() => {
    const list = tree?.files ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return list.slice(0, 300);
    return list.filter((f) => f.path.toLowerCase().includes(term)).slice(0, 200);
  }, [tree, query]);

  const changedOnly = useMemo(() => changed.filter((f) => !createdSet.has(f.path)), [changed, createdSet]);
  const searching = query.trim().length > 0;
  const displayPath = file?.path ?? selectedPath ?? "";
  const displayName = displayPath ? baseName(displayPath) : "";
  const rootLabel = tree?.dir ? baseName(tree.dir) : dir ? baseName(dir) : "Kibon Chat";

  const copyFile = async () => {
    if (!file?.text) return;
    try {
      await navigator.clipboard.writeText(file.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <aside
      aria-label="파일 미리보기 패널"
      className="fixed inset-0 z-[45] flex h-full w-full shrink-0 flex-col border-l border-line/70 bg-surface shadow-[-16px_0_50px_-30px_rgba(0,0,0,0.3)] xl:static xl:z-auto xl:h-auto xl:w-[min(42vw,600px)] xl:shadow-none"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/50 px-3 sm:px-4">
        {selectedPath ? (
          <>
            <button
              type="button"
              onClick={() => onSelectPath(null)}
              title="파일 목록"
              aria-label="파일 목록"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <ListIcon className="h-4 w-4" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold tracking-[-0.01em]">{displayName || "파일"}</p>
              <p className="truncate font-mono text-[10px] text-muted" title={displayPath}>
                {displayPath}
              </p>
            </div>
            <IconAction
              label="파일 새로고침"
              onClick={() => setReloadKey((n) => n + 1)}
              icon={<RefreshIcon className="h-4 w-4" />}
            />
            {file?.text ? (
              <IconAction
                label={copied ? "복사됨" : "파일 내용 복사"}
                onClick={() => void copyFile()}
                icon={copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
              />
            ) : null}
            {selectedPath && (file?.kind === "image" || file?.kind === "pdf") ? (
              <LinkIcon
                href={fileUrl(dir, selectedPath, true)}
                label="새 창에서 열기"
                icon={<ArrowUpRightIcon className="h-4 w-4" />}
              />
            ) : null}
            {selectedPath ? (
              <LinkIcon
                href={fileUrl(dir, selectedPath, true, true)}
                label="파일 다운로드"
                download={displayName || undefined}
                icon={<DownloadIcon className="h-4 w-4" />}
              />
            ) : null}
            <IconAction label="파일 패널 닫기" onClick={onClose} icon={<XIcon className="h-4 w-4" />} />
          </>
        ) : (
          <>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
              <PanelRightIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[13px] font-semibold tracking-[-0.01em]">파일 미리보기</h2>
              <p className="truncate font-mono text-[10px] text-muted">{rootLabel}</p>
            </div>
            <IconAction
              label="파일 새로고침"
              onClick={() => setReloadKey((n) => n + 1)}
              icon={<RefreshIcon className="h-4 w-4" />}
            />
            <IconAction label="파일 패널 닫기" onClick={onClose} icon={<XIcon className="h-4 w-4" />} />
          </>
        )}
      </header>

      {selectedPath ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {file && !fileLoading && !fileError ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line/60 bg-canvas/30 px-4 py-2 text-[10.5px] text-muted">
              <span className="rounded-md border border-line/70 bg-surface px-1.5 py-0.5 font-medium">
                {KIND_LABELS[file.kind]}
                {file.language ? ` · ${file.language}` : ""}
              </span>
              <span>{formatBytes(file.size)}</span>
              {file.truncated ? (
                <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">
                  일부만 표시
                </span>
              ) : null}
              <span className="ml-auto font-mono text-[9.5px] text-muted/80">
                {new Date(file.mtime).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
              </span>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-auto">
            {fileLoading ? (
              <div className="flex h-40 items-center justify-center gap-2 text-xs text-muted">
                <RefreshIcon className="h-3.5 w-3.5 animate-spin" /> 파일을 불러오는 중…
              </div>
            ) : fileError ? (
              <div className="m-4 rounded-2xl border border-danger/25 bg-danger/[0.06] p-4 text-xs leading-relaxed text-danger">
                <p>{fileError}</p>
                <div className="mt-3 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReloadKey((n) => n + 1)}
                    className="rounded-xl border border-danger/25 px-3 py-1.5 text-[11px] hover:bg-danger/10"
                  >
                    다시 시도
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectPath(null)}
                    className="rounded-xl border border-line/80 px-3 py-1.5 text-[11px] text-ink hover:bg-surface-2"
                  >
                    파일 목록
                  </button>
                </div>
              </div>
            ) : file ? (
              <FilePreviewBody file={file} dir={dir} />
            ) : null}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="relative mb-3">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="파일 검색…"
              className="w-full rounded-xl border border-line/80 bg-canvas/60 py-2 pl-8 pr-3 text-[12px] outline-none transition-colors placeholder:text-muted/70 focus:border-accent/50"
            />
          </div>

          {treeError ? (
            <div className="mb-3 rounded-2xl border border-danger/25 bg-danger/[0.06] px-3 py-2.5 text-xs text-danger">
              {treeError}
            </div>
          ) : null}

          {!searching && created.length > 0 ? (
            <section className="mb-4">
              <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">
                <SparkIcon className="h-3 w-3 text-accent" /> 이 대화에서 만든 파일 ({created.length})
              </p>
              <div className="space-y-0.5">
                {created.map((path) => (
                  <FileRow
                    key={path}
                    path={path}
                    accent
                    meta={
                      <span className="shrink-0 rounded-md border border-accent/20 bg-accent/10 px-1.5 py-0.5 text-[9.5px] font-medium text-accent">
                        생성
                      </span>
                    }
                    onClick={() => onSelectPath(path)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {!searching && changedOnly.length > 0 ? (
            <section className="mb-4">
              <p className="mb-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">
                작업 폴더 변경 파일 ({changedOnly.length})
              </p>
              <div className="space-y-0.5">
                {changedOnly.map((f) => (
                  <FileRow
                    key={f.path}
                    path={f.path}
                    meta={
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-medium ${
                          f.untracked
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-surface-2 text-muted"
                        }`}
                      >
                        {f.status}
                      </span>
                    }
                    onClick={() => {
                      if (!f.code.includes("D")) onSelectPath(f.path);
                    }}
                  />
                ))}
              </div>
            </section>
          ) : null}

          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">
                {searching ? `검색 결과 (${filteredFiles.length})` : `작업 폴더 파일 (${tree?.files.length ?? 0}${tree?.truncated ? "+" : ""})`}
              </p>
              <span className="flex items-center gap-1 truncate font-mono text-[9.5px] text-muted/70" title={tree?.dir}>
                <FolderOpenIcon className="h-3 w-3" /> {rootLabel}
              </span>
            </div>
            {treeLoading ? (
              <p className="px-1 py-4 text-xs text-muted">파일 목록을 불러오는 중…</p>
            ) : filteredFiles.length === 0 ? (
              <p className="px-1 py-4 text-center text-[11.5px] text-muted">
                {searching ? "검색 결과가 없습니다." : "표시할 파일이 없습니다."}
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredFiles.map((f) => (
                  <FileRow key={f.path} path={f.path} onClick={() => onSelectPath(f.path)} />
                ))}
              </div>
            )}
            {!searching && tree?.truncated ? (
              <p className="mt-2 px-1 text-[10px] text-muted">파일이 많아 일부만 표시했습니다. 검색해 보세요.</p>
            ) : null}
          </section>
        </div>
      )}
    </aside>
  );
}

function FilePreviewBody({ file, dir }: { file: PreviewFile; dir: string | null }) {
  if (file.kind === "image") {
    return (
      <div className="flex min-h-[260px] items-center justify-center bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.035),transparent_70%)] p-4 sm:p-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={fileUrl(dir, file.path, true)}
          alt={file.name}
          className="max-h-[calc(100vh-16rem)] max-w-full rounded-2xl border border-line/60 bg-surface object-contain shadow-sm"
        />
      </div>
    );
  }
  if (file.kind === "pdf") {
    return (
      <iframe
        src={fileUrl(dir, file.path, true)}
        title={file.name}
        className="h-full min-h-[480px] w-full border-0 bg-white"
      />
    );
  }
  if (file.kind === "binary") {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line/80 bg-canvas text-muted">
          <FileIcon className="h-6 w-6" />
        </span>
        <div>
          <p className="text-[13px] font-medium">{file.name}</p>
          <p className="mt-1 text-[11.5px] text-muted">이 형식은 미리보기를 지원하지 않습니다. 다운로드해서 확인하세요.</p>
        </div>
        <a
          href={fileUrl(dir, file.path, true, true)}
          download={file.name}
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-xs font-medium text-canvas transition-opacity hover:opacity-90"
        >
          <DownloadIcon className="h-3.5 w-3.5" /> 다운로드
        </a>
      </div>
    );
  }

  if (file.kind === "markdown") {
    return (
      <div className="px-4 py-5 sm:px-6">
        {file.text ? (
          <div className="artifact-markdown">
            <Markdown content={rewriteMarkdownImages(file.text, dir, file.path)} />
          </div>
        ) : (
          <p className="text-xs text-muted">(빈 파일)</p>
        )}
        {file.truncated ? (
          <p className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
            파일이 커서 일부만 표시합니다. 전체 내용은 다운로드하세요.
          </p>
        ) : null}
      </div>
    );
  }

  if (file.kind === "code") {
    const text = file.text ?? "";
    const fence = fenceFor(text);
    return (
      <div className="px-3 py-4 sm:px-4">
        {text ? (
          text.length <= 150_000 ? (
            <div className="artifact-code">
              <Markdown content={`${fence}${file.language ?? ""}\n${text}\n${fence}`} />
            </div>
          ) : (
            <pre className="overflow-auto rounded-2xl border border-line/70 bg-[#0d1117] p-4 font-mono text-[11.5px] leading-relaxed text-[#e6edf3]">
              {text}
            </pre>
          )
        ) : (
          <p className="px-2 text-xs text-muted">(빈 파일)</p>
        )}
        {file.truncated ? (
          <p className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
            파일이 커서 일부만 표시합니다. 전체 내용은 다운로드하세요.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="px-4 py-4 sm:px-5">
      {file.text ? (
        <pre className="whitespace-pre-wrap break-words rounded-2xl border border-line/70 bg-canvas/50 p-4 font-mono text-[11.5px] leading-[1.7] text-ink/90">
          {file.text}
        </pre>
      ) : (
        <p className="text-xs text-muted">(빈 파일)</p>
      )}
      {file.truncated ? (
        <p className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          파일이 커서 일부만 표시합니다. 전체 내용은 다운로드하세요.
        </p>
      ) : null}
    </div>
  );
}
