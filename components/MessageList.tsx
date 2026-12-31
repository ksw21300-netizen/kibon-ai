"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { modelDisplayName, type MessageMeta, type ToolTrace } from "@/lib/types";
import Markdown from "./Markdown";
import {
  ArrowDownIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  CopyIcon,
  FileIcon,
  PencilIcon,
  RotateIcon,
  WrenchIcon,
} from "./icons";
import { BrandLockup, BrandMark } from "./Brand";

export type UiMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
  meta?: MessageMeta | null;
};

export type StreamView = {
  index: number;
  model: string;
  text: string;
  reasoning: string;
  tools: ToolTrace[];
};

const SUGGESTIONS = [
  "넥스트JS와 리액트 차이를 쉽게 설명해줘",
  "파이썬으로 파일 정리 스크립트 짜줘",
  "이메일 답장을 정중하게 써줘",
  "SQL 인덱스가 뭐야?",
];

type Props = {
  messages: UiMessage[];
  streams: StreamView[];
  error: string | null;
  notice?: string | null;
  scrollSignal: number;
  streaming: boolean;
  onSuggestion: (text: string) => void;
  onRegenerate: () => void;
  onEdit: (id: number, content: string) => void;
};

export default function MessageList({
  messages,
  streams,
  error,
  notice = null,
  scrollSignal,
  streaming,
  onSuggestion,
  onRegenerate,
  onEdit,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");

  // Auto-scroll while the user is at the bottom
  useEffect(() => {
    if (atBottomRef.current) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, streams, error, notice]);

  // Force scroll on send / session switch
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [scrollSignal]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    if (near !== atBottomRef.current) {
      atBottomRef.current = near;
      setAtBottom(near);
    }
  };

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    atBottomRef.current = true;
    setAtBottom(true);
  };

  const startEdit = (message: UiMessage) => {
    setEditingId(message.id);
    setEditingText(message.content);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditingText("");
  };
  const saveEdit = () => {
    if (editingId === null || !editingText.trim()) return;
    const id = editingId;
    const text = editingText.trim();
    setEditingId(null);
    setEditingText("");
    onEdit(id, text);
  };

  const empty = messages.length === 0 && streams.length === 0 && !error && !notice;
  const danglingUser = !streaming && messages.length > 0 && messages[messages.length - 1].role === "user";
  const lastAssistantIndex = findLastAssistantIndex(messages);
  const canRegenerate = !streaming && lastAssistantIndex > 0;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-[792px] px-4 py-8 sm:px-8">
          {empty ? (
            <EmptyState onSuggestion={onSuggestion} />
          ) : (
            <div className="flex flex-col gap-7">
              {messages.map((m, i) => {
                if (m.role === "user") {
                  return (
                    <UserBubble
                      key={m.id}
                      message={m}
                      canEdit={!streaming}
                      editing={editingId === m.id}
                      editingText={editingText}
                      onChangeEditingText={setEditingText}
                      onStartEdit={() => startEdit(m)}
                      onCancelEdit={cancelEdit}
                      onSaveEdit={saveEdit}
                    />
                  );
                }
                return (
                  <AssistantBubble
                    key={m.id}
                    message={m}
                    canRegenerate={canRegenerate && i === lastAssistantIndex}
                    onRegenerate={onRegenerate}
                  />
                );
              })}

              {streams.map((s) => (
                <StreamingBubble key={s.index} stream={s} />
              ))}

              {danglingUser ? (
                <div className="fade-up flex gap-3.5">
                  <Avatar />
                  <div className="flex flex-1 items-center pt-0.5">
                    <button
                      type="button"
                      onClick={onRegenerate}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted shadow-sm transition-all hover:border-ink/20 hover:text-ink"
                    >
                      <RotateIcon className="h-3.5 w-3.5" /> 답변 생성
                    </button>
                  </div>
                </div>
              ) : null}

              {notice ? (
                <div className="fade-up rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] px-4 py-3 text-[13px] leading-relaxed text-amber-900 dark:text-amber-200">
                  {notice}
                </div>
              ) : null}

              {error ? (
                <div className="fade-up rounded-2xl border border-danger/25 bg-danger/[0.07] px-4 py-3 text-[13px] leading-relaxed text-danger">
                  {error}
                </div>
              ) : null}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {!atBottom ? (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line/80 bg-surface/90 px-3.5 py-1.5 text-xs font-medium shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)] backdrop-blur transition-colors hover:bg-surface"
        >
          <ArrowDownIcon className="h-3.5 w-3.5" />
          맨 아래로
        </button>
      ) : null}
    </div>
  );
}

function findLastAssistantIndex(messages: UiMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") return i;
  }
  return -1;
}

function EmptyState({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="relative flex min-h-[58vh] flex-col items-center justify-center px-2 text-center">
      <div
        className="pointer-events-none absolute top-6 h-60 w-60 rounded-full bg-accent/[0.07] blur-3xl"
        aria-hidden
      />
      <BrandLockup className="relative mb-7 h-[88px] drop-shadow-[0_16px_30px_rgba(0,0,0,0.08)] sm:h-[96px]" />
      <p className="relative text-[10px] font-semibold uppercase tracking-[0.24em] text-muted/80">
        Private AI Workspace
      </p>
      <h1 className="relative mt-3 text-[30px] font-semibold tracking-[-0.045em] sm:text-[36px]">
        무엇을 도와드릴까요?
      </h1>
      <p className="relative mt-3 max-w-md text-[13.5px] leading-relaxed text-muted">
        내 컴퓨터에서 돌아가는 AI와 대화하세요. 대화 내용은 이 컴퓨터의{" "}
        <code className="rounded-md border border-line/80 bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink/80">
          data/chat.db
        </code>
        에만 저장됩니다.
      </p>
      <div className="relative mt-9 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SUGGESTIONS.map((s, i) => (
          <button
            key={s}
            onClick={() => onSuggestion(s)}
            className="group relative flex items-center gap-3 rounded-2xl border border-line/80 bg-surface/70 px-4 py-3.5 text-left text-[13px] font-medium leading-snug shadow-[0_1px_0_rgba(0,0,0,0.02)] backdrop-blur transition-all hover:-translate-y-0.5 hover:border-ink/15 hover:bg-surface hover:shadow-[0_14px_34px_-22px_rgba(0,0,0,0.35)]"
          >
            <span className="font-mono text-[10px] font-normal text-muted/65">0{i + 1}</span>
            <span className="flex-1">{s}</span>
            <ArrowUpRightIcon className="h-3.5 w-3.5 shrink-0 text-muted/50 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
          </button>
        ))}
      </div>
    </div>
  );
}

function UserBubble({
  message,
  canEdit,
  editing,
  editingText,
  onChangeEditingText,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
}: {
  message: UiMessage;
  canEdit: boolean;
  editing: boolean;
  editingText: string;
  onChangeEditingText: (v: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
}) {
  if (editing) {
    return (
      <div className="fade-up flex flex-col gap-2.5 rounded-2xl border border-accent/40 bg-surface p-4 shadow-[0_14px_36px_-24px_rgba(0,0,0,0.3)]">
        <textarea
          autoFocus
          value={editingText}
          onChange={(e) => onChangeEditingText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSaveEdit();
            } else if (e.key === "Escape") {
              onCancelEdit();
            }
          }}
          rows={3}
          className="max-h-60 w-full resize-y rounded-xl bg-transparent text-[0.9375rem] leading-relaxed outline-none"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancelEdit}
            className="rounded-xl border border-line px-3 py-1.5 text-xs transition-colors hover:bg-surface-2"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onSaveEdit}
            disabled={!editingText.trim()}
            className="rounded-xl bg-ink px-3.5 py-1.5 text-xs font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            저장 후 다시 답변
          </button>
        </div>
        <p className="text-[11px] text-muted">저장하면 이 메시지 이후의 답변은 새로 만들어집니다. (Enter 저장 · Esc 취소)</p>
      </div>
    );
  }

  return (
    <div className="fade-up group flex justify-end">
      <div className="flex max-w-[84%] flex-col items-end gap-1">
        <div className="user-bubble rounded-[22px] rounded-br-[7px] px-4 py-3">
          <Markdown content={message.content} />
        </div>
        {canEdit ? (
          <button
            type="button"
            title="메시지 수정"
            aria-label="메시지 수정"
            onClick={onStartEdit}
            className="rounded-lg p-1.5 text-muted opacity-0 transition-all hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover:opacity-100"
          >
            <PencilIcon className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AssistantBubble({
  message,
  canRegenerate,
  onRegenerate,
}: {
  message: UiMessage;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  return (
    <div className="fade-up group flex gap-3.5">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {message.meta?.reasoning ? (
          <details className="group/reasoning mb-3 rounded-2xl border border-line/80 bg-surface/60 px-3.5 py-2.5 text-xs text-muted">
            <summary className="flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-muted transition-colors select-none hover:text-ink">
              <ChevronDownIcon className="chevron h-3.5 w-3.5" />
              사고 과정
            </summary>
            <div className="mt-2.5 max-h-64 overflow-y-auto border-t border-line/70 pt-2.5 leading-relaxed whitespace-pre-wrap">
              {message.meta.reasoning}
            </div>
          </details>
        ) : null}
        <Markdown content={message.content} />
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-muted">
          {message.model ? (
            <span className="mr-1 rounded-full border border-line/80 bg-surface/60 px-2 py-0.5 text-[10px] font-medium tracking-wide text-muted">
              {modelDisplayName(message.model)}
            </span>
          ) : null}
          <span className="opacity-70 transition-opacity group-hover:opacity-100">
            <IconButton label="답변 복사" onClick={() => void copyText(message.content)} icon={<CopyIcon className="h-3.5 w-3.5" />} />
          </span>
          {canRegenerate ? (
            <span className="opacity-70 transition-opacity group-hover:opacity-100">
              <IconButton label="다시 생성" onClick={onRegenerate} icon={<RotateIcon className="h-3.5 w-3.5" />} />
            </span>
          ) : null}
        </div>
        <MetaLine meta={message.meta} />
      </div>
    </div>
  );
}

function StreamingBubble({ stream }: { stream: StreamView }) {
  return (
    <div className="fade-up flex gap-3.5">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-2 inline-flex rounded-full border border-line/80 bg-surface/60 px-2 py-0.5 text-[10px] font-medium tracking-wide text-muted">
          {modelDisplayName(stream.model)}
        </div>
        {stream.tools.length ? (
          <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
            {stream.tools.map((t, i) => (
              <span
                key={i}
                title={`${t.args}\n→ ${t.result}`}
                className="inline-flex items-center gap-1 rounded-lg border border-line/80 bg-surface/70 px-2 py-0.5"
              >
                <WrenchIcon className="h-3 w-3" /> {t.name}
              </span>
            ))}
          </div>
        ) : null}
        {stream.reasoning ? (
          <details open className="group/reasoning mb-3 rounded-2xl border border-line/80 bg-surface/60 px-3.5 py-2.5 text-xs text-muted">
            <summary className="flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-muted select-none">
              <ChevronDownIcon className="chevron h-3.5 w-3.5" />
              사고 과정
            </summary>
            <div className="mt-2.5 max-h-64 overflow-y-auto border-t border-line/70 pt-2.5 leading-relaxed whitespace-pre-wrap">
              {stream.reasoning}
            </div>
          </details>
        ) : null}
        {stream.text ? (
          <Markdown content={stream.text} />
        ) : (
          <div className="flex h-7 items-center gap-1.5" aria-label="답변 작성 중">
            <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
            <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
            <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
          </div>
        )}
      </div>
    </div>
  );
}

function MetaLine({ meta }: { meta?: MessageMeta | null }) {
  if (!meta) return null;
  const { sources, tools, usage, trimmed } = meta;
  if (!sources?.length && !tools?.length && !trimmed && !usage?.completionTokens) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
      {trimmed ? (
        <span className="rounded-lg bg-surface-2/80 px-2 py-0.5">이전 메시지 {trimmed}개 생략</span>
      ) : null}
      {tools?.map((t, i) => (
        <span
          key={i}
          title={`${t.args}\n→ ${t.result}`}
          className="inline-flex items-center gap-1 rounded-lg border border-line/70 bg-surface/70 px-2 py-0.5"
        >
          <WrenchIcon className="h-3 w-3" /> {t.name}
        </span>
      ))}
      {sources?.map((s, i) => (
        <span
          key={i}
          title={s.preview}
          className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-lg border border-line/70 bg-surface/70 px-2 py-0.5"
        >
          <FileIcon className="h-3 w-3 shrink-0" /> <span className="truncate">{s.file}</span>
        </span>
      ))}
      {usage?.completionTokens ? (
        <span className="font-mono text-[10px] text-muted/80">
          {usage.promptTokens ? `입력 ${usage.promptTokens.toLocaleString()} · ` : ""}
          출력 {usage.completionTokens.toLocaleString()} tok
          {usage.tokPerSec ? ` · ${usage.tokPerSec} tok/s` : ""}
        </span>
      ) : null}
    </div>
  );
}

function Avatar() {
  return (
    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line/80 bg-surface shadow-sm">
      <BrandMark className="h-4 w-4" />
    </div>
  );
}

function IconButton({ label, onClick, icon }: { label: string; onClick: () => void; icon: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {icon}
    </button>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // clipboard unavailable
  }
}
