"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MessageMeta, ToolTrace } from "@/lib/types";
import Markdown from "./Markdown";
import {
  ArrowDownIcon,
  CopyIcon,
  FileIcon,
  PencilIcon,
  RotateIcon,
  SparkIcon,
  UserIcon,
  WrenchIcon,
} from "./icons";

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
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {empty ? (
            <EmptyState onSuggestion={onSuggestion} />
          ) : (
            <div className="flex flex-col gap-6">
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
                <div className="fade-up flex gap-3">
                  <Avatar />
                  <div className="flex flex-1 items-center pt-0.5">
                    <button
                      type="button"
                      onClick={onRegenerate}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-ink"
                    >
                      <RotateIcon className="h-3.5 w-3.5" /> 답변 생성
                    </button>
                  </div>
                </div>
              ) : null}

              {notice ? (
                <div className="fade-up rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
                  {notice}
                </div>
              ) : null}

              {error ? (
                <div className="fade-up rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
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
          className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium shadow-md transition-colors hover:bg-surface-2"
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
    <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accent-ink shadow-sm">
        <SparkIcon className="h-7 w-7" strokeWidth={1.6} />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">무엇을 도와드릴까요?</h1>
      <p className="mt-2 max-w-md text-sm text-muted">
        내 컴퓨터에서 돌아가는 AI와 대화하세요. 대화 내용은 이 컴퓨터의 <code className="text-xs">data/chat.db</code>에만
        저장됩니다.
      </p>
      <div className="mt-8 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onSuggestion(s)}
            className="rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm text-ink transition-colors hover:border-accent/50 hover:bg-surface-2"
          >
            {s}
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
      <div className="fade-up flex flex-col gap-2 rounded-2xl border border-accent/50 bg-surface p-3">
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
          className="max-h-60 w-full resize-y rounded-lg bg-transparent text-[0.9375rem] leading-relaxed outline-none"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancelEdit}
            className="rounded-lg border border-line px-3 py-1 text-xs transition-colors hover:bg-surface-2"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onSaveEdit}
            disabled={!editingText.trim()}
            className="rounded-lg bg-accent px-3 py-1 text-xs font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            저장 후 다시 답변
          </button>
        </div>
        <p className="text-[11px] text-muted">저장하면 이 메시지 이후의 답변은 새로 만들어집니다. (Enter 저장 · Esc 취소)</p>
      </div>
    );
  }

  return (
    <div className="fade-up group flex justify-end gap-3">
      <div className="flex max-w-[85%] flex-col items-end gap-1">
        <div className="user-bubble rounded-2xl rounded-tr-md bg-surface-2 px-4 py-2.5">
          <Markdown content={message.content} />
        </div>
        {canEdit ? (
          <button
            type="button"
            title="메시지 수정"
            aria-label="메시지 수정"
            onClick={onStartEdit}
            className="rounded-md p-1 text-muted opacity-0 transition-all hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover:opacity-100"
          >
            <PencilIcon className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <div className="mt-0.5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted sm:flex">
        <UserIcon className="h-4 w-4" />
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
    <div className="fade-up flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {message.meta?.reasoning ? (
          <details className="mb-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-muted">
            <summary className="cursor-pointer font-medium select-none">사고 과정</summary>
            <div className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed">
              {message.meta.reasoning}
            </div>
          </details>
        ) : null}
        <Markdown content={message.content} />
        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
          {message.model ? <span className="mr-1 font-medium">{message.model}</span> : null}
          <IconButton label="답변 복사" onClick={() => void copyText(message.content)} icon={<CopyIcon className="h-3.5 w-3.5" />} />
          {canRegenerate ? (
            <IconButton label="다시 생성" onClick={onRegenerate} icon={<RotateIcon className="h-3.5 w-3.5" />} />
          ) : null}
        </div>
        <MetaLine meta={message.meta} />
      </div>
    </div>
  );
}

function StreamingBubble({ stream }: { stream: StreamView }) {
  return (
    <div className="fade-up flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-1 text-[11px] font-medium text-muted">{stream.model}</div>
        {stream.tools.length ? (
          <div className="mb-2 flex flex-wrap gap-1 text-[11px] text-muted">
            {stream.tools.map((t, i) => (
              <span
                key={i}
                title={`${t.args}\n→ ${t.result}`}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5"
              >
                <WrenchIcon className="h-3 w-3" /> {t.name}
              </span>
            ))}
          </div>
        ) : null}
        {stream.reasoning ? (
          <details open className="mb-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-muted">
            <summary className="cursor-pointer font-medium select-none">사고 과정</summary>
            <div className="mt-2 whitespace-pre-wrap leading-relaxed">{stream.reasoning}</div>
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
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
      {trimmed ? (
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5">이전 메시지 {trimmed}개 생략</span>
      ) : null}
      {tools?.map((t, i) => (
        <span
          key={i}
          title={`${t.args}\n→ ${t.result}`}
          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5"
        >
          <WrenchIcon className="h-3 w-3" /> {t.name}
        </span>
      ))}
      {sources?.map((s, i) => (
        <span
          key={i}
          title={s.preview}
          className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-md border border-line bg-surface px-1.5 py-0.5"
        >
          <FileIcon className="h-3 w-3 shrink-0" /> <span className="truncate">{s.file}</span>
        </span>
      ))}
      {usage?.completionTokens ? (
        <span>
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
    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-accent">
      <SparkIcon className="h-4 w-4" />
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
