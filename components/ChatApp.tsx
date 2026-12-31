"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSettings } from "@/lib/store";
import { useSkills } from "@/lib/skill-store";
import { DEFAULT_VISION_HELPER_MODEL, type ChatMessage, type ModelInfo, type SessionInfo, type Settings } from "@/lib/types";
import Composer from "./Composer";
import MessageList, { type StreamView, type UiMessage } from "./MessageList";
import ModelSelect from "./ModelSelect";
import SettingsDialog from "./SettingsDialog";
import Sidebar from "./Sidebar";
import { ColumnsIcon, DownloadIcon, MenuIcon } from "./icons";
import { BrandMark } from "./Brand";
import { sessionToMarkdown } from "@/lib/export";

const subscribeNoop = () => () => {};

function toUiMessages(list: ChatMessage[]): UiMessage[] {
  return list.flatMap((m) =>
    m.role === "system"
      ? []
      : [
          {
            id: m.id,
            role: m.role,
            content: m.content,
            model: m.model,
            meta: m.meta,
          } as UiMessage,
        ],
  );
}

type NoticeEvent = { type: "notice"; message: string };
type DeltaEvent = { type: "delta"; stream: number; delta: string };
type ReasoningEvent = { type: "reasoning"; stream: number; delta: string };
type ToolEventMsg = { type: "tool"; stream: number; tool: { name: string; args: string; result: string } };
type DoneEvent = {
  type: "done";
  stream: number;
  sessionId?: string;
  created?: boolean;
  messageId?: number | null;
  content?: string;
  meta?: UiMessage["meta"];
  partial?: boolean;
};
type ErrorEvent = { type: "error"; stream?: number; error: string };
type StreamEvent = NoticeEvent | DeltaEvent | ReasoningEvent | ToolEventMsg | DoneEvent | ErrorEvent;

export default function ChatApp() {
  const baseUrl = useSettings((s) => s.baseUrl);
  const apiKey = useSettings((s) => s.apiKey);
  const model = useSettings((s) => s.model);
  const system = useSettings((s) => s.system);
  const temperature = useSettings((s) => s.temperature);
  const contextTokens = useSettings((s) => s.contextTokens);
  const maxTokens = useSettings((s) => s.maxTokens);
  const responseStyle = useSettings((s) => s.responseStyle);
  const theme = useSettings((s) => s.theme);
  const keepAlive = useSettings((s) => s.keepAlive);
  const toolsEnabled = useSettings((s) => s.toolsEnabled);
  const ragEnabled = useSettings((s) => s.ragEnabled);
  const embeddingModel = useSettings((s) => s.embeddingModel);
  const compareModel = useSettings((s) => s.compareModel);
  const imageBackend = useSettings((s) => s.imageBackend);
  const imageEndpoint = useSettings((s) => s.imageEndpoint);
  const imageModel = useSettings((s) => s.imageModel);
  const updateSettings = useSettings((s) => s.update);
  const selectedSkills = useSkills((s) => s.selected);

  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);

  const [modelsState, setModelsState] = useState<{
    key: string;
    models: ModelInfo[];
    error: string | null;
    source: string | null;
  }>({ key: "", models: [], error: null, source: null });

  const [streams, setStreams] = useState<StreamView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modelRefresh, setModelRefresh] = useState(0);
  const [searchSignal, setSearchSignal] = useState(0);
  const [scrollSignal, setScrollSignal] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  // Incremented whenever the user switches view; in-flight streams ignore stale events.
  const viewRef = useRef(0);
  // Incremented for every chat run; stale post-stream syncs are ignored.
  const runSeqRef = useRef(0);

  const connectionKey = `${baseUrl}\u0000${apiKey}\u0000${modelRefresh}`;
  const modelsCurrent = modelsState.key === connectionKey;
  const models = useMemo(
    () => (modelsState.key === connectionKey ? modelsState.models : []),
    [modelsState.key, modelsState.models, connectionKey],
  );
  const modelsError = modelsCurrent ? modelsState.error : null;
  const modelSource = modelsCurrent ? modelsState.source : null;
  const loadingModels = mounted && !modelsCurrent;
  const streaming = streams.length > 0;
  const connected = !modelsError && models.length > 0;
  const chatModels = useMemo(() => {
    const list = models.filter((m) => !m.embedding);
    return list.length > 0 ? list : models;
  }, [models]);

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/sessions", { cache: "no-store" });
      const data = await res.json();
      setSessions(data.sessions ?? []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSessions();
  }, [mounted, loadSessions]);

  // Fetch the model list whenever the connection settings change
  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    const key = connectionKey;
    const params = new URLSearchParams({ baseUrl, apiKey });
    fetch(`/api/models?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { models?: ModelInfo[]; error?: string; source?: string }) => {
        if (cancelled) return;
        const list = data.models ?? [];
        setModelsState({ key, models: list, error: data.error ?? null, source: data.source ?? null });
        const chatList = list.filter((m) => !m.embedding);
        // Prefer the lightest chat model for the initial pick (big models load slowly / use lots of RAM)
        const candidates = [...(chatList.length > 0 ? chatList : list)].sort(
          (a, b) => (a.size ?? Number.POSITIVE_INFINITY) - (b.size ?? Number.POSITIVE_INFINITY),
        );
        const current = useSettings.getState().model;
        const currentInfo = list.find((m) => m.id === current);
        if ((!current || !currentInfo || currentInfo.embedding) && candidates.length > 0) {
          updateSettings({ model: candidates[0].id });
        }
      })
      .catch(() => {
        if (!cancelled) setModelsState({ key, models: [], error: "모델 목록을 불러오지 못했습니다.", source: null });
      });
    return () => {
      cancelled = true;
    };
  }, [mounted, connectionKey, baseUrl, apiKey, updateSettings]);

  // Theme (system / light / dark) — always apply an explicit class so dark: utilities match
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      root.classList.toggle("dark", dark);
      root.classList.toggle("light", !dark);
    };
    apply();
    if (theme === "system") {
      media.addEventListener("change", apply);
      return () => media.removeEventListener("change", apply);
    }
  }, [theme]);

  // Cmd/Ctrl+K focuses conversation search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSidebarOpen(true);
        setSearchSignal((n) => n + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stop = () => {
    abortRef.current?.abort();
  };

  function newChat() {
    viewRef.current += 1;
    stop();
    setActiveId(null);
    setMessages([]);
    setStreams([]);
    setError(null);
    setNotice(null);
    setSidebarOpen(false);
    setScrollSignal((n) => n + 1);
  }

  async function openSession(id: string) {
    viewRef.current += 1;
    stop();
    setSidebarOpen(false);
    setError(null);
    setNotice(null);
    setStreams([]);
    try {
      const res = await fetch(`/api/sessions/${id}`, { cache: "no-store" });
      if (!res.ok) throw new Error("대화를 불러오지 못했습니다.");
      const data = (await res.json()) as { session: SessionInfo; messages: ChatMessage[] };
      setActiveId(id);
      setMessages(toUiMessages(data.messages));
      // Restore the conversation's own settings (model / system prompt / temperature)
      const patch: Partial<Settings> = {};
      if (data.session.model) patch.model = data.session.model;
      if (data.session.system) patch.system = data.session.system;
      if (typeof data.session.temperature === "number") patch.temperature = data.session.temperature;
      if (Object.keys(patch).length) updateSettings(patch);
      setScrollSignal((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "대화를 불러오지 못했습니다.");
    }
  }

  async function deleteSession(id: string) {
    try {
      await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (id === activeId) {
        viewRef.current += 1;
        stop();
        setActiveId(null);
        setMessages([]);
        setStreams([]);
        setError(null);
        setNotice(null);
      }
    } catch {
      // ignore
    }
  }

  function generateTitle(sid: string, titleModel: string) {
    const s = useSettings.getState();
    fetch(`/api/sessions/${sid}/title`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: s.baseUrl, apiKey: s.apiKey, model: titleModel }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { session?: SessionInfo } | null) => {
        if (data?.session) {
          setSessions((prev) => prev.map((x) => (x.id === sid ? data.session! : x)));
        }
      })
      .catch(() => {});
  }

  type RunOptions = {
    history: { role: "user" | "assistant"; content: string }[];
    sessionId: string | null;
    fromMessageId?: number | null;
    editMessage?: boolean;
    compare: string | null;
  };

  async function runChat(opts: RunOptions) {
    const view = viewRef.current;
    const runId = ++runSeqRef.current;
    const primaryModel = model;
    const modelsToRun = [primaryModel, ...(opts.compare && opts.compare !== primaryModel ? [opts.compare] : [])];

    const controller = new AbortController();
    abortRef.current = controller;
    setStreams(modelsToRun.map((m, i) => ({ index: i, model: m, text: "", reasoning: "", tools: [] })));

    const accs = new Map<number, string>();
    const completed = new Set<number>();
    let sessionId = opts.sessionId;
    let created = false;

    const supportsVisionFor = (id: string) => {
      const info = models.find((m) => m.id === id);
      if (info?.provider === "claude" || info?.provider === "codex" || info?.provider === "hermes") return true;
      if (info?.capabilities && info.capabilities.length > 0) return info.capabilities.includes("vision");
      return true;
    };
    const supportsToolsFor = (id: string) => {
      const info = models.find((m) => m.id === id);
      if (info?.provider === "claude" || info?.provider === "codex" || info?.provider === "hermes") return true;
      if (info?.capabilities && info.capabilities.length > 0) return info.capabilities.includes("tools");
      return true;
    };
    const supportsVision = supportsVisionFor(primaryModel);
    const visionModels = modelsToRun.filter((m) => supportsVisionFor(m));
    const toolsModels = toolsEnabled ? modelsToRun.filter((m) => supportsToolsFor(m)) : [];
    const visionHelperModel =
      models.find((m) => m.provider !== "claude" && m.provider !== "codex" && m.provider !== "hermes" && !m.embedding && m.capabilities?.includes("vision"))?.id ??
      DEFAULT_VISION_HELPER_MODEL;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: opts.sessionId,
          model: primaryModel,
          compareModel: opts.compare ?? "",
          system,
          temperature,
          baseUrl,
          apiKey,
          messages: opts.history,
          ollama: modelSource === "ollama",
          contextTokens,
          maxTokens,
          responseStyle,
          keepAlive,
          toolsEnabled,
          toolsModels,
          ragEnabled,
          embeddingModel,
          vision: supportsVision,
          visionModels,
          visionHelperModel,
          imageBackend,
          imageEndpoint,
          imageModel,
          fromMessageId: opts.fromMessageId ?? null,
          editMessage: opts.editMessage ?? false,
          skillIds: selectedSkills.map((s) => s.id),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `요청에 실패했습니다. (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let index: number;
        while ((index = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const line = raw.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;

          let event: StreamEvent;
          try {
            event = JSON.parse(line.slice(6)) as StreamEvent;
          } catch {
            continue;
          }

          if (event.type === "notice") {
            if (viewRef.current === view) setNotice(event.message);
            continue;
          }
          if (viewRef.current !== view) continue;

          const si = typeof event.stream === "number" ? event.stream : 0;
          if (event.type === "delta") {
            accs.set(si, (accs.get(si) ?? "") + event.delta);
            setStreams((prev) =>
              prev.map((s) => (s.index === si ? { ...s, text: s.text + event.delta } : s)),
            );
          } else if (event.type === "reasoning") {
            setStreams((prev) =>
              prev.map((s) => (s.index === si ? { ...s, reasoning: s.reasoning + event.delta } : s)),
            );
          } else if (event.type === "tool") {
            setStreams((prev) =>
              prev.map((s) => (s.index === si ? { ...s, tools: [...s.tools, event.tool] } : s)),
            );
          } else if (event.type === "done") {
            completed.add(si);
            if (event.sessionId) {
              sessionId = event.sessionId;
              setActiveId(event.sessionId);
            }
            if (event.created) created = true;
            const streamModel = modelsToRun[si] ?? primaryModel;
            const finalContent = event.content ?? accs.get(si) ?? "";
            if (event.messageId && finalContent) {
              setMessages((prev) => [
                ...prev,
                {
                  id: event.messageId as number,
                  role: "assistant",
                  content: finalContent,
                  model: streamModel,
                  meta: event.meta ?? null,
                },
              ]);
            }
            setStreams((prev) => prev.filter((s) => s.index !== si));
          } else if (event.type === "error") {
            completed.add(si);
            setError(event.error);
            setStreams((prev) => prev.filter((s) => s.index !== si));
          }
        }
      }
    } catch (e) {
      if (viewRef.current === view && (e as Error).name !== "AbortError") {
        setError(e instanceof Error ? e.message : "요청에 실패했습니다.");
      }
    } finally {
      abortRef.current = null;
      if (viewRef.current === view) {
        // Keep whatever partial text arrived for streams that never sent "done"
        for (const [si, text] of accs) {
          if (!completed.has(si) && text.trim()) {
            setMessages((prev) => [
              ...prev,
              {
                id: -Date.now() - si,
                role: "assistant",
                content: text,
                model: modelsToRun[si] ?? primaryModel,
              },
            ]);
          }
        }
        setStreams([]);
        if (sessionId) {
          const sid = sessionId;
          const wasAborted = controller.signal.aborted;
          void (async () => {
            // After an abort give the server a moment to persist the partial answer
            if (wasAborted) await new Promise((r) => setTimeout(r, 250));
            if (viewRef.current !== view || runSeqRef.current !== runId) return;
            try {
              const res = await fetch(`/api/sessions/${sid}`, { cache: "no-store" });
              if (!res.ok) return;
              const data = (await res.json()) as { messages: ChatMessage[] };
              if (viewRef.current !== view || runSeqRef.current !== runId) return;
              // Replace optimistic ids with the real DB messages (fixes retries/edit after failed or partial answers)
              if (data.messages?.length) setMessages(toUiMessages(data.messages));
            } catch {
              // keep optimistic messages
            }
          })();
        }
      }
      void loadSessions();
      if (created && sessionId && viewRef.current === view && !controller.signal.aborted) {
        generateTitle(sessionId, primaryModel);
      }
    }
  }

  function send(text: string) {
    const content = text.trim();
    if (!content || abortRef.current) return;
    if (!model) {
      setError("모델이 선택되지 않았습니다. 오른쪽 위에서 모델을 고르거나 설정을 확인하세요.");
      return;
    }
    setError(null);
    setNotice(null);
    const history = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content },
    ];
    setMessages((prev) => [...prev, { id: -Date.now(), role: "user", content }]);
    setScrollSignal((n) => n + 1);
    void runChat({ history, sessionId: activeId, compare: compareModel || null });
  }

  async function regenerate() {
    if (abortRef.current) return;
    if (!model) {
      setError("모델이 선택되지 않았습니다.");
      return;
    }
    // Regenerate from the latest user message: works both for a normal answer
    // and for a dangling user message whose answer was empty or interrupted.
    let ui = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        ui = i;
        break;
      }
    }
    if (ui < 0) return;

    const userMsg = messages[ui];
    const kept = messages.slice(0, ui + 1);
    const history = kept.map((m) => ({ role: m.role, content: m.content }));
    let fromMessageId: number | null = userMsg.id > 0 ? userMsg.id : null;
    if (fromMessageId === null && activeId) {
      // Optimistic (not yet synced) message: look up the real DB id so the server
      // reuses the existing user message instead of inserting a duplicate.
      try {
        const res = await fetch(`/api/sessions/${activeId}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { messages: ChatMessage[] };
          const serverUser = [...(data.messages ?? [])].reverse().find((m) => m.role === "user");
          if (serverUser) fromMessageId = serverUser.id;
        }
      } catch {
        // fall back to inserting a new user message
      }
    }
    setError(null);
    setNotice(null);
    setMessages(kept);
    setScrollSignal((n) => n + 1);
    void runChat({
      history,
      sessionId: activeId,
      fromMessageId,
      editMessage: false,
      compare: compareModel || null,
    });
  }

  function editMessage(id: number, newContent: string) {
    if (abortRef.current) return;
    if (!model) {
      setError("모델이 선택되지 않았습니다.");
      return;
    }
    const idx = messages.findIndex((m) => m.id === id);
    if (idx < 0) return;
    const edited = { ...messages[idx], content: newContent };
    const kept = [...messages.slice(0, idx), edited];
    const history = kept.map((m) => ({ role: m.role, content: m.content }));
    setError(null);
    setNotice(null);
    setMessages(kept);
    setScrollSignal((n) => n + 1);
    void runChat({
      history,
      sessionId: activeId,
      fromMessageId: id > 0 ? id : null,
      editMessage: true,
      compare: compareModel || null,
    });
  }

  function toggleCompare() {
    if (compareModel) {
      updateSettings({ compareModel: "" });
      return;
    }
    const other = chatModels.find((m) => m.id !== model);
    if (!other) {
      setError("비교할 다른 모델이 없습니다. 먼저 모델을 하나 더 받으세요.");
      return;
    }
    updateSettings({ compareModel: other.id });
  }

  const activeSession = sessions.find((s) => s.id === activeId);

  const exportChat = useCallback(() => {
    if (!messages.length) return;
    const title = activeSession?.title?.trim() || "Kibon Chat";
    const md = sessionToMarkdown(title, messages);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safe = title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "kibon-chat";
    a.href = url;
    a.download = `${safe}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [activeSession?.title, messages]);

  if (!mounted) {
    return (
      <div className="app-backdrop flex h-dvh items-center justify-center text-muted">
        <BrandMark className="h-7 w-7 animate-pulse" alt="Kibon Chat" />
      </div>
    );
  }

  const compareModels = chatModels.filter((m) => m.id !== model || m.id === compareModel);

  return (
    <div className="app-backdrop flex h-dvh overflow-hidden text-ink">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        open={sidebarOpen}
        baseUrl={baseUrl}
        modelCount={models.length}
        connected={connected}
        searchSignal={searchSignal}
        onClose={() => setSidebarOpen(false)}
        onSelect={(id) => void openSession(id)}
        onNew={newChat}
        onDelete={(id) => void deleteSession(id)}
        onRenamed={(session) =>
          setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)))
        }
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line/70 bg-canvas/70 px-3 backdrop-blur-xl sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="사이드바 열기"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink md:hidden"
          >
            <MenuIcon className="h-4 w-4" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h1 className="truncate text-[14px] font-medium tracking-[-0.01em] text-ink/90">
              {activeSession?.title ?? "새 대화"}
            </h1>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={exportChat}
              disabled={!messages.length}
              title="대화 내보내기 (Markdown)"
              aria-label="대화 내보내기"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line/80 bg-surface/80 text-muted shadow-sm transition-all hover:border-line hover:bg-surface hover:text-ink disabled:opacity-35"
            >
              <DownloadIcon className="h-4 w-4" />
            </button>
            <ModelSelect
              models={compareModels}
              value={model}
              loading={loadingModels}
              onChange={(m) => {
                updateSettings({ model: m });
                if (compareModel === m) {
                  const next = models.find((x) => x.id !== m);
                  updateSettings({ compareModel: next?.id ?? "" });
                }
              }}
              onRefresh={() => setModelRefresh((n) => n + 1)}
            />
            <button
              type="button"
              onClick={toggleCompare}
              aria-pressed={Boolean(compareModel)}
              title={compareModel ? "비교 모드 끄기" : "두 모델의 답변을 나란히 비교"}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium shadow-sm transition-all ${
                compareModel
                  ? "border-accent/40 bg-accent/10 text-ink"
                  : "border-line/80 bg-surface/80 text-muted hover:border-line hover:bg-surface hover:text-ink"
              }`}
            >
              <ColumnsIcon className="h-4 w-4" />
              <span className="hidden sm:inline">비교</span>
            </button>
            {compareModel ? (
              <ModelSelect
                models={compareModels}
                value={compareModel}
                loading={loadingModels}
                onChange={(m) => updateSettings({ compareModel: m === model ? "" : m })}
                onRefresh={() => setModelRefresh((n) => n + 1)}
              />
            ) : null}
          </div>
        </header>

        {modelsError && !streaming ? (
          <div className="border-b border-danger/20 bg-danger/[0.06] px-4 py-2 text-center text-xs text-danger">
            모델 목록 오류: {modelsError}
          </div>
        ) : null}

        <MessageList
          messages={messages}
          streams={streams}
          error={error}
          notice={notice}
          scrollSignal={scrollSignal}
          streaming={streaming}
          onSuggestion={(text) => send(text)}
          onRegenerate={regenerate}
          onEdit={editMessage}
        />

        <Composer
          onSend={send}
          onQuickSend={send}
          onStop={stop}
          streaming={streaming}
          disabled={!model}
          modelSource={modelSource}
          onOpenSession={(id) => void openSession(id)}
          onLoopsChanged={() => void loadSessions()}
        />
      </main>

      {settingsOpen ? (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          models={models}
          onRefreshModels={() => setModelRefresh((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}
