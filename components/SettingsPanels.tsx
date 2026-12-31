"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ModelInfo } from "@/lib/types";
import type { ServerSettings } from "@/lib/server-settings";
import { BellIcon, BrainIcon, ChartIcon, DatabaseIcon, DiffIcon, RefreshIcon, ShieldIcon, TrashIcon } from "./icons";

/* ---------------- shared helpers ---------------- */

async function fetchSettings(): Promise<ServerSettings> {
  const res = await fetch("/api/settings", { cache: "no-store" });
  const data = (await res.json()) as { settings?: ServerSettings; error?: string };
  if (!res.ok || !data.settings) throw new Error(data.error ?? "설정을 불러오지 못했습니다.");
  return data.settings;
}

async function patchSettings(patch: unknown): Promise<ServerSettings> {
  const res = await fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await res.json()) as { settings?: ServerSettings; error?: string };
  if (!res.ok || !data.settings) throw new Error(data.error ?? "설정을 저장하지 못했습니다.");
  return data.settings;
}

function PanelTitle({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="mb-4 flex items-start gap-2.5">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line/80 bg-canvas/60 text-accent">
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h3>
        {desc ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{desc}</p> : null}
      </div>
    </div>
  );
}

function FieldRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[10.5px] leading-relaxed text-muted">{hint}</span> : null}
    </label>
  );
}

const inputClass =
  "w-full rounded-xl border border-line/80 bg-canvas/70 px-3 py-2 text-[12.5px] outline-none transition-colors focus:border-accent/50 focus:ring-4 focus:ring-accent/10";

const btnClass =
  "inline-flex items-center gap-1.5 rounded-xl border border-line/80 bg-surface px-3 py-1.5 text-[12px] transition-colors hover:bg-surface-2 disabled:opacity-40";

const primaryBtnClass =
  "inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-1.5 text-[12px] font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-40";

function StatusLine({ saved, error }: { saved?: string | null; error?: string | null }) {
  if (!saved && !error) return null;
  return (
    <p className={`mt-2 text-[11px] ${error ? "text-danger" : "text-emerald-600 dark:text-emerald-400"}`}>
      {error ?? saved}
    </p>
  );
}

function modelDatalist(models: ModelInfo[], listId: string) {
  const ids = Array.from(new Set(models.filter((m) => !m.embedding).map((m) => m.id)));
  if (!ids.includes("auto")) ids.unshift("auto");
  return (
    <datalist id={listId}>
      {ids.map((id) => (
        <option key={id} value={id} />
      ))}
    </datalist>
  );
}

/* ---------------- Memory ---------------- */

type MemoryInfo = {
  id: string;
  scope: "global" | "session" | "project";
  scopeKey: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

type MemoryStatus = {
  baseUrl: string;
  model: string;
  totalMessages: number;
  embeddedMessages: number;
  memories: number;
  indexedNow: number;
  error?: string;
};

const SCOPE_LABEL: Record<string, string> = { global: "전역", session: "대화", project: "프로젝트" };

export function MemoryPanel({
  activeSessionId,
  workingDir,
}: {
  activeSessionId?: string | null;
  workingDir?: string | null;
}) {
  const [memories, setMemories] = useState<MemoryInfo[]>([]);
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [scope, setScope] = useState<"global" | "session" | "project">("global");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/memories", { cache: "no-store" });
      const data = (await res.json()) as { memories?: MemoryInfo[]; status?: MemoryStatus; error?: string };
      if (!res.ok) throw new Error(data.error ?? "메모리를 불러오지 못했습니다.");
      setMemories(data.memories ?? []);
      setStatus(data.status ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "메모리를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const scopeKey = scope === "session" ? (activeSessionId ?? "") : scope === "project" ? (workingDir ?? "") : "";
  const scopeAvailable = scope === "global" || Boolean(scopeKey);

  const add = async () => {
    if (!content.trim() || !scopeAvailable || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, scopeKey, content }),
      });
      const data = (await res.json()) as { memories?: MemoryInfo[]; status?: MemoryStatus; error?: string };
      if (!res.ok) throw new Error(data.error ?? "메모리를 저장하지 못했습니다.");
      setMemories(data.memories ?? []);
      setStatus(data.status ?? null);
      setContent("");
      setMessage("메모리를 저장했습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "메모리를 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/memories/${id}`, { method: "DELETE" });
      const data = (await res.json()) as { memories?: MemoryInfo[]; status?: MemoryStatus; error?: string };
      if (!res.ok) throw new Error(data.error ?? "삭제하지 못했습니다.");
      setMemories(data.memories ?? []);
      setStatus(data.status ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "삭제하지 못했습니다.");
    }
  };

  const reindex = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/memories/reindex", { method: "POST" });
      const data = (await res.json()) as { status?: MemoryStatus; error?: string };
      if (!res.ok || !data.status) throw new Error(data.error ?? "재인덱싱에 실패했습니다.");
      setStatus(data.status);
      if (data.status.error) {
        setError(`임베딩 서버 오류: ${data.status.error}`);
      } else {
        setMessage(data.status.indexedNow > 0 ? `${data.status.indexedNow}개 메시지를 인덱싱했습니다.` : "이미 모든 메시지가 인덱싱되어 있습니다.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "재인덱싱에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PanelTitle
        icon={<BrainIcon className="h-4 w-4" />}
        title="대화 메모리 & 시맨틱 검색"
        desc="중요한 사실을 메모리로 저장하면 관련 대화에 자동으로 참고됩니다. 메시지 임베딩으로 대화 검색도 의미 기반으로 동작합니다."
      />
      {loading ? <p className="text-xs text-muted">불러오는 중…</p> : null}
      {status ? (
        <div className="mb-4 rounded-2xl border border-line/80 bg-canvas/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11.5px] leading-relaxed text-muted">
              <p>
                메시지 임베딩{" "}
                <span className="font-medium text-ink">
                  {status.embeddedMessages}/{status.totalMessages}
                </span>
                {" · "}메모리 <span className="font-medium text-ink">{status.memories}</span>개
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted/80">
                {status.model} · {status.baseUrl}
              </p>
            </div>
            <button type="button" onClick={() => void reindex()} disabled={busy} className={btnClass}>
              <RefreshIcon className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              메시지 임베딩 다시 인덱싱
            </button>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            Ollama에 임베딩 모델(<code>nomic-embed-text</code> 등)이 있어야 시맨틱 검색이 동작합니다. 없으면 키워드 검색만 사용됩니다.
          </p>
        </div>
      ) : null}

      <div className="mb-4 rounded-2xl border border-line/80 bg-canvas/60 p-3.5">
        <div className="mb-2 grid grid-cols-3 gap-1.5">
          {(["global", "session", "project"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              className={`rounded-xl border px-2 py-1.5 text-[12px] transition-colors ${
                scope === s ? "border-accent bg-accent/10 font-medium text-ink" : "border-line/80 hover:bg-surface-2"
              }`}
            >
              {SCOPE_LABEL[s]}
            </button>
          ))}
        </div>
        {scope === "session" ? (
          <p className="mb-2 truncate text-[10.5px] text-muted">
            {activeSessionId ? `대상 대화: ${activeSessionId}` : "먼저 대화를 선택하세요."}
          </p>
        ) : null}
        {scope === "project" ? (
          <p className="mb-2 truncate text-[10.5px] text-muted">
            {workingDir ? `대상 폴더: ${workingDir}` : "먼저 작업 폴더를 선택하세요."}
          </p>
        ) : null}
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={2}
          placeholder="예: 답변은 항상 한국어로 짧게 해줘. / 이 프로젝트는 Next.js 16 + SQLite를 사용해."
          className={`${inputClass} resize-y leading-relaxed`}
        />
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={() => void add()}
            disabled={!content.trim() || !scopeAvailable || busy}
            className={primaryBtnClass}
          >
            + 메모리 추가
          </button>
        </div>
        <StatusLine saved={message} error={error} />
      </div>

      <div className="space-y-1.5">
        {memories.length === 0 && !loading ? (
          <p className="rounded-xl border border-dashed border-line/80 px-3 py-5 text-center text-[11.5px] text-muted">
            저장된 메모리가 없습니다.
          </p>
        ) : null}
        {memories.map((m) => (
          <div key={m.id} className="flex items-start gap-2 rounded-xl border border-line/80 bg-surface px-3 py-2">
            <span className="mt-0.5 shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-[9.5px] font-medium text-muted">
              {SCOPE_LABEL[m.scope] ?? m.scope}
            </span>
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap text-[12px] leading-relaxed">{m.content}</p>
              {m.scope !== "global" && m.scopeKey ? (
                <p className="mt-0.5 truncate font-mono text-[9.5px] text-muted/80">{m.scopeKey}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void remove(m.id)}
              title="메모리 삭제"
              aria-label="메모리 삭제"
              className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-danger"
            >
              <TrashIcon className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Routing ---------------- */

export function RoutingPanel({ models }: { models: ModelInfo[] }) {
  const [enabled, setEnabled] = useState(true);
  const [preferred, setPreferred] = useState("claude-sonnet");
  const [local, setLocal] = useState("qwen3-vl:8b");
  const [fallbackText, setFallbackText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const settings = await fetchSettings();
        if (cancelled) return;
        setEnabled(settings.routing.enabled);
        setPreferred(settings.routing.preferredModel);
        setLocal(settings.routing.localModel);
        setFallbackText(settings.routing.fallbackModels.join(", "));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "설정을 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const fallbackModels = fallbackText
        .split(/[\n,]+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .slice(0, 8);
      const settings = await patchSettings({
        routing: {
          enabled,
          preferredModel: preferred.trim() || "claude-sonnet",
          localModel: local.trim() || "qwen3-vl:8b",
          fallbackModels,
        },
      });
      setEnabled(settings.routing.enabled);
      setPreferred(settings.routing.preferredModel);
      setLocal(settings.routing.localModel);
      setFallbackText(settings.routing.fallbackModels.join(", "));
      setSaved("라우팅 설정을 저장했습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="text-xs text-muted">불러오는 중…</p>;

  return (
    <div>
      <PanelTitle
        icon={<DiffIcon className="h-4 w-4" />}
        title="모델 자동 라우팅 & 폴백"
        desc="모델 목록에서 '자동 선택 (Auto)'을 고르면 간단한 질문은 로컬 모델, 복잡한 질문은 상위 모델로 자동 라우팅합니다. 선택한 모델이 첫 응답 전에 실패하면 폴백 체인 순서대로 다시 시도합니다."
      />
      {modelDatalist(models, "routing-model-options")}
      <div className="space-y-4 rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-surface px-3 py-2.5">
          <span>
            <span className="block text-[12.5px] font-medium">자동 라우팅 · 폴백 사용</span>
            <span className="mt-0.5 block text-[10.5px] text-muted">끄면 선택한 모델만 사용합니다.</span>
          </span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldRow label="복잡한 질문용 모델 (preferred)" hint="코드·분석·긴 질문·첨부파일이 있을 때 선택됩니다.">
            <input value={preferred} onChange={(e) => setPreferred(e.target.value)} list="routing-model-options" className={inputClass} spellCheck={false} />
          </FieldRow>
          <FieldRow label="간단한 질문용 모델 (local)" hint="짧고 단순한 질문에 빠르게 답할 로컬 모델입니다.">
            <input value={local} onChange={(e) => setLocal(e.target.value)} list="routing-model-options" className={inputClass} spellCheck={false} />
          </FieldRow>
        </div>
        <FieldRow label="폴백 모델 순서" hint="쉼표 또는 줄바꿈으로 구분합니다. 실패한 모델 다음 순서부터 시도합니다. (예: claude-sonnet, codex-gpt-6-luna, qwen3-vl:8b)">
          <textarea
            value={fallbackText}
            onChange={(e) => setFallbackText(e.target.value)}
            rows={2}
            className={`${inputClass} font-mono leading-relaxed`}
            spellCheck={false}
          />
        </FieldRow>
        <div className="flex items-center justify-between gap-2">
          <StatusLine saved={saved} error={error} />
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryBtnClass}>
            {saving ? "저장 중…" : "라우팅 저장"}
          </button>
        </div>
      </div>
      <p className="mt-3 text-[10.5px] leading-relaxed text-muted">
        자동 선택은 첨부 이미지·코드 블록·긴 문장·복잡한 키워드가 있으면 preferred 모델을, 짧은 인사·단순 질문은 local 모델을 먼저 시도합니다. 실패(연결 오류·빈 답변 등)가 첫 출력 전에 발생하면 다음 모델로 넘어가며 화면에 알림이 표시됩니다.
      </p>
    </div>
  );
}

/* ---------------- Notifications & Bots ---------------- */

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function NotificationsPanel({ models }: { models: ModelInfo[] }) {
  const [telegram, setTelegram] = useState({ token: "", chatId: "", enabled: false, botEnabled: false });
  const [slack, setSlack] = useState({ webhookUrl: "", botToken: "", appToken: "", botEnabled: false });
  const [notify, setNotify] = useState({ loops: true, longTasks: true, longTaskSeconds: 15 });
  const [defaultModel, setDefaultModel] = useState("hermes-agent");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pushCount, setPushCount] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const settings = await fetchSettings();
        if (cancelled) return;
        setTelegram(settings.telegram);
        setSlack(settings.slack);
        setNotify(settings.notify);
        setDefaultModel(settings.bots.defaultModel);
        const pushRes = await fetch("/api/push", { cache: "no-store" });
        const pushData = (await pushRes.json()) as { publicKey?: string; count?: number };
        if (!cancelled) setPushCount(pushData.count ?? 0);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "설정을 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager.getSubscription();
          if (!cancelled) setPushSubscribed(Boolean(sub));
        } catch {
          // ignore
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveAll = useCallback(
    async (showMessage = true): Promise<boolean> => {
      setSaving(true);
      setError(null);
      setSaved(null);
      try {
        const settings = await patchSettings({
          telegram,
          slack,
          notify: {
            loops: notify.loops,
            longTasks: notify.longTasks,
            longTaskSeconds: Math.max(3, Math.min(600, Number(notify.longTaskSeconds) || 15)),
          },
          bots: { defaultModel: defaultModel.trim() || "hermes-agent" },
        });
        setTelegram(settings.telegram);
        setSlack(settings.slack);
        setNotify(settings.notify);
        setDefaultModel(settings.bots.defaultModel);
        if (showMessage) setSaved("알림·봇 설정을 저장했습니다.");
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [telegram, slack, notify, defaultModel],
  );

  const testChannel = async (channel: "telegram" | "slack") => {
    setSaved(null);
    setError(null);
    const ok = await saveAll(false);
    if (!ok) return;
    try {
      const res = await fetch("/api/notify/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      });
      const data = (await res.json()) as {
        results?: { telegram?: { ok: boolean; error?: string }; slack?: { ok: boolean; error?: string } };
      };
      const result = channel === "telegram" ? data.results?.telegram : data.results?.slack;
      if (result?.ok) setSaved(`${channel === "telegram" ? "Telegram" : "Slack"} 테스트 알림을 보냈습니다.`);
      else setError(result?.error ?? "테스트 알림을 보내지 못했습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "테스트 알림을 보내지 못했습니다.");
    }
  };

  const enablePush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("이 브라우저는 웹 푸시를 지원하지 않습니다.");
      }
      if (typeof Notification === "undefined") throw new Error("Notification API를 지원하지 않습니다.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("브라우저 알림 권한이 필요합니다.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const keyRes = await fetch("/api/push", { cache: "no-store" });
      const keyData = (await keyRes.json()) as { publicKey?: string };
      if (!keyData.publicKey) throw new Error("서버 VAPID 키를 받지 못했습니다.");
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }
      const json = sub.toJSON();
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      const data = (await res.json()) as { count?: number; error?: string };
      if (!res.ok) throw new Error(data.error ?? "구독을 저장하지 못했습니다.");
      setPushSubscribed(true);
      setPushCount(data.count ?? pushCount);
      setPushMessage("브라우저 푸시 알림이 연결되었습니다.");
    } catch (e) {
      setPushError(e instanceof Error ? e.message : "푸시를 연결하지 못했습니다.");
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" });
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      const res = await fetch("/api/push", { cache: "no-store" });
      const data = (await res.json()) as { count?: number };
      setPushCount(data.count ?? 0);
      setPushMessage("브라우저 푸시 구독을 해제했습니다.");
    } catch (e) {
      setPushError(e instanceof Error ? e.message : "구독을 해제하지 못했습니다.");
    } finally {
      setPushBusy(false);
    }
  };

  const testPush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json()) as { sent?: number; failed?: number; error?: string };
      if (!res.ok) throw new Error(data.error ?? "푸시 테스트에 실패했습니다.");
      setPushMessage(`푸시 테스트: 전송 ${data.sent ?? 0} · 실패 ${data.failed ?? 0}`);
    } catch (e) {
      setPushError(e instanceof Error ? e.message : "푸시 테스트에 실패했습니다.");
    } finally {
      setPushBusy(false);
    }
  };

  if (loading) return <p className="text-xs text-muted">불러오는 중…</p>;

  return (
    <div>
      <PanelTitle
        icon={<BellIcon className="h-4 w-4" />}
        title="완료 알림 & Telegram / Slack 봇"
        desc="긴 작업이나 루프가 끝나면 Telegram·Slack·브라우저 푸시로 알려줍니다. 봇을 켜면 Telegram/Slack에서 직접 대화를 이어갈 수 있습니다."
      />
      {modelDatalist(models, "bot-model-options")}

      <div className="space-y-4">
        <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
          <p className="mb-2 text-[12.5px] font-semibold">Telegram</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldRow label="봇 토큰" hint="BotFather에서 받은 토큰">
              <input
                value={telegram.token}
                onChange={(e) => setTelegram((t) => ({ ...t, token: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="123456:ABC-DEF…"
                spellCheck={false}
              />
            </FieldRow>
            <FieldRow label="채팅 ID (chat_id)" hint="비워두면 봇에게 첫 메시지를 보낸 채팅이 자동 연결됩니다.">
              <input
                value={telegram.chatId}
                onChange={(e) => setTelegram((t) => ({ ...t, chatId: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="자동 연결"
                spellCheck={false}
              />
            </FieldRow>
          </div>
          <div className="mt-3 flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={telegram.enabled}
                onChange={(e) => setTelegram((t) => ({ ...t, enabled: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              완료 알림 보내기
            </label>
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={telegram.botEnabled}
                onChange={(e) => setTelegram((t) => ({ ...t, botEnabled: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              텔레그램 봇으로 대화 받기 (롱 폴링)
            </label>
            <button type="button" onClick={() => void testChannel("telegram")} disabled={saving} className={btnClass}>
              텔레그램 테스트
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
          <p className="mb-2 text-[12.5px] font-semibold">Slack</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldRow label="Incoming Webhook URL" hint="완료 알림 전용 웹훅 URL">
              <input
                value={slack.webhookUrl}
                onChange={(e) => setSlack((s) => ({ ...s, webhookUrl: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="https://hooks.slack.com/services/…"
                spellCheck={false}
              />
            </FieldRow>
            <FieldRow label="Slack 봇 모델" hint="봇이 답변할 때 사용할 모델 (auto 가능)">
              <input
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                list="bot-model-options"
                className={`${inputClass} font-mono`}
                spellCheck={false}
              />
            </FieldRow>
            <FieldRow label="Bot Token (xoxb-…)" hint="Socket Mode 봇 답장용">
              <input
                value={slack.botToken}
                onChange={(e) => setSlack((s) => ({ ...s, botToken: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="xoxb-…"
                spellCheck={false}
              />
            </FieldRow>
            <FieldRow label="App Token (xapp-…)" hint="Socket Mode 연결용 (connections:write)">
              <input
                value={slack.appToken}
                onChange={(e) => setSlack((s) => ({ ...s, appToken: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="xapp-…"
                spellCheck={false}
              />
            </FieldRow>
          </div>
          <div className="mt-3 flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={slack.botEnabled}
                onChange={(e) => setSlack((s) => ({ ...s, botEnabled: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Slack 봇으로 대화 받기 (Socket Mode)
            </label>
            <button type="button" onClick={() => void testChannel("slack")} disabled={saving} className={btnClass}>
              Slack 테스트
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
          <p className="mb-2 text-[12.5px] font-semibold">알림 이벤트</p>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={notify.loops}
                onChange={(e) => setNotify((n) => ({ ...n, loops: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              루프 완료 알림
            </label>
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={notify.longTasks}
                onChange={(e) => setNotify((n) => ({ ...n, longTasks: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              오래 걸린 채팅 완료 알림
            </label>
            <label className="flex items-center gap-2 text-[12px]">
              기준 시간
              <input
                type="number"
                min={3}
                max={600}
                value={notify.longTaskSeconds}
                onChange={(e) => setNotify((n) => ({ ...n, longTaskSeconds: Number(e.target.value) }))}
                className="w-16 rounded-lg border border-line/80 bg-canvas/70 px-2 py-1 text-[12px] outline-none"
              />
              초 이상
            </label>
          </div>
          <p className="mt-2 text-[10.5px] text-muted">
            봇 사용법: Telegram/Slack에서 봇에게 메시지를 보내면 대화가 이어집니다. <code>/new</code>로 새 대화를 시작하세요.
          </p>
        </div>

        <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12.5px] font-semibold">브라우저 웹 푸시</p>
              <p className="mt-0.5 text-[10.5px] text-muted">
                구독 {pushCount}개 · HTTPS 또는 localhost에서 동작합니다. (iPhone은 홈 화면에 추가한 PWA에서 지원)
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pushSubscribed ? (
                <button type="button" onClick={() => void disablePush()} disabled={pushBusy} className={btnClass}>
                  구독 해제
                </button>
              ) : (
                <button type="button" onClick={() => void enablePush()} disabled={pushBusy} className={btnClass}>
                  {pushBusy ? "연결 중…" : "푸시 알림 켜기"}
                </button>
              )}
              <button type="button" onClick={() => void testPush()} disabled={pushBusy} className={btnClass}>
                푸시 테스트
              </button>
            </div>
          </div>
          <StatusLine saved={pushMessage} error={pushError} />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <StatusLine saved={saved} error={error} />
        <button type="button" onClick={() => void saveAll()} disabled={saving} className={primaryBtnClass}>
          {saving ? "저장 중…" : "알림·봇 설정 저장"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Safety & Tool logs ---------------- */

type ApprovalInfo = {
  id: string;
  sessionId: string | null;
  toolName: string;
  args: string;
  status: string;
  createdAt: string;
  decidedAt: string | null;
};

type ToolLogInfo = {
  id: number;
  sessionId: string | null;
  toolName: string;
  args: string;
  result: string;
  approved: boolean;
  source: string;
  createdAt: string;
};

export function SafetyPanel() {
  const [safetyMode, setSafetyMode] = useState(false);
  const [approvals, setApprovals] = useState<ApprovalInfo[]>([]);
  const [logs, setLogs] = useState<ToolLogInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, approvalsRes, logsRes] = await Promise.all([
        fetchSettings(),
        fetch("/api/approvals?status=pending", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/tools/logs?limit=100", { cache: "no-store" }).then((r) => r.json()),
      ]);
      setSafetyMode(settings.safetyMode);
      setApprovals((approvalsRes as { approvals?: ApprovalInfo[] }).approvals ?? []);
      setLogs((logsRes as { logs?: ToolLogInfo[] }).logs ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const toggleSafety = async (next: boolean) => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const settings = await patchSettings({ safetyMode: next });
      setSafetyMode(settings.safetyMode);
      setMessage(next ? "안전 모드가 켜졌습니다. 쓰기/명령/이미지 편집 도구는 승인 후 실행됩니다." : "안전 모드가 꺼졌습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const decide = async (id: string, decision: "approved" | "rejected") => {
    try {
      const res = await fetch(`/api/approvals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) throw new Error("승인 처리에 실패했습니다.");
      setApprovals((prev) => prev.filter((a) => a.id !== id));
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "승인 처리에 실패했습니다.");
    }
  };

  const clearLogs = async () => {
    try {
      const res = await fetch("/api/tools/logs?all=1", { method: "DELETE" });
      if (res.ok) setLogs([]);
    } catch {
      // ignore
    }
  };

  if (loading) return <p className="text-xs text-muted">불러오는 중…</p>;

  return (
    <div>
      <PanelTitle
        icon={<ShieldIcon className="h-4 w-4" />}
        title="안전 모드 & 도구 실행 로그"
        desc="안전 모드를 켜면 파일 쓰기(write_file), 명령 실행(run_command), 이미지 편집(edit_image), 플러그인 도구를 실행하기 전에 승인 창이 뜹니다. 읽기 전용 도구와 모든 도구 실행 기록은 로그에 남습니다."
      />
      <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div>
          <p className="text-[12.5px] font-medium">도구 실행 전 승인 (안전 모드)</p>
          <p className="mt-0.5 text-[10.5px] text-muted">Hermes Agent의 내부 터미널 도구는 실행 후 로그만 기록됩니다.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={safetyMode}
          disabled={saving}
          onClick={() => void toggleSafety(!safetyMode)}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${safetyMode ? "bg-accent" : "bg-line"}`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${safetyMode ? "left-[22px]" : "left-0.5"}`}
          />
        </button>
      </div>
      <StatusLine saved={message} error={error} />

      {approvals.length > 0 ? (
        <div className="mb-4 space-y-1.5">
          <p className="text-[11px] font-semibold text-muted">승인 대기 ({approvals.length})</p>
          {approvals.map((a) => (
            <div key={a.id} className="rounded-xl border border-accent/30 bg-accent/[0.06] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-medium">{a.toolName}</p>
                <div className="flex gap-1">
                  <button type="button" onClick={() => void decide(a.id, "approved")} className={primaryBtnClass}>
                    승인
                  </button>
                  <button type="button" onClick={() => void decide(a.id, "rejected")} className={btnClass}>
                    거부
                  </button>
                </div>
              </div>
              <pre className="mt-1 max-h-24 overflow-auto font-mono text-[10px] text-muted">{a.args}</pre>
            </div>
          ))}
        </div>
      ) : null}

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-semibold">도구 실행 로그</p>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => void load()} className={btnClass}>
              <RefreshIcon className="h-3 w-3" />
              새로고침
            </button>
            <button type="button" onClick={() => void clearLogs()} disabled={logs.length === 0} className={btnClass}>
              <TrashIcon className="h-3 w-3" />
              기록 지우기
            </button>
          </div>
        </div>
        {logs.length === 0 ? (
          <p className="px-1 py-4 text-center text-[11.5px] text-muted">도구 실행 기록이 없습니다.</p>
        ) : (
          <div className="max-h-[46vh] space-y-1 overflow-y-auto">
            {logs.map((log) => (
              <details key={log.id} className="rounded-xl border border-line/70 bg-surface px-3 py-2 text-[11.5px]">
                <summary className="flex cursor-pointer list-none items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${log.approved ? "bg-emerald-500" : "bg-danger"}`} />
                  <span className="font-medium">{log.toolName}</span>
                  <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{log.source}</span>
                  {!log.approved ? <span className="text-[10px] text-danger">거부됨</span> : null}
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-muted">
                    {new Date(log.createdAt).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </span>
                </summary>
                <div className="mt-2 space-y-1.5">
                  <div>
                    <p className="text-[10px] font-semibold text-muted">인자</p>
                    <pre className="mt-0.5 max-h-28 overflow-auto whitespace-pre-wrap rounded-lg bg-canvas/70 p-2 font-mono text-[10px]">{log.args}</pre>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-muted">결과</p>
                    <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-canvas/70 p-2 font-mono text-[10px]">{log.result || "(결과 없음)"}</pre>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Usage ---------------- */

type UsageSummary = {
  days: number;
  totals: { requests: number; errors: number; promptTokens: number; completionTokens: number; avgMs: number };
  byModel: { model: string; provider: string | null; requests: number; errors: number; promptTokens: number; completionTokens: number; avgMs: number }[];
  daily: { date: string; requests: number; errors: number; promptTokens: number; completionTokens: number }[];
  recent: { id: number; sessionId: string | null; model: string; provider: string | null; promptTokens: number; completionTokens: number; ms: number; source: string; error: string | null; createdAt: string }[];
};

function fmtNum(n: number): string {
  return n.toLocaleString("ko-KR");
}

export function UsagePanel() {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (d: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/usage?days=${d}`, { cache: "no-store" });
      const json = (await res.json()) as UsageSummary & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "사용량을 불러오지 못했습니다.");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "사용량을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(days);
  }, [days, load]);

  const maxRequests = useMemo(() => Math.max(1, ...(data?.daily.map((d) => d.requests) ?? [1])), [data]);
  const totalTokens = (data?.totals.promptTokens ?? 0) + (data?.totals.completionTokens ?? 0);

  return (
    <div>
      <PanelTitle
        icon={<ChartIcon className="h-4 w-4" />}
        title="사용량 대시보드"
        desc="모델별 요청 수·토큰·응답 시간·오류를 기록합니다. (로컬 추정치이며 청구서와 다를 수 있습니다)"
      />
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {[7, 14, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                days === d ? "border-accent bg-accent/10 text-ink" : "border-line/80 text-muted hover:bg-surface-2"
              }`}
            >
              {d}일
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void load(days)} className={btnClass}>
          <RefreshIcon className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          새로고침
        </button>
      </div>
      {error ? <p className="mb-2 text-xs text-danger">{error}</p> : null}
      {loading && !data ? <p className="text-xs text-muted">불러오는 중…</p> : null}
      {data ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["요청", fmtNum(data.totals.requests)],
              ["오류", fmtNum(data.totals.errors)],
              ["토큰", fmtNum(totalTokens)],
              ["평균 응답", `${(data.totals.avgMs / 1000).toFixed(1)}초`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-line/80 bg-canvas/60 p-3">
                <p className="text-[10px] font-medium text-muted">{label}</p>
                <p className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em]">{value}</p>
              </div>
            ))}
          </div>

          <div className="mb-3 rounded-2xl border border-line/80 bg-canvas/60 p-3.5">
            <p className="mb-2 text-[12px] font-semibold">일별 요청</p>
            <div className="flex h-28 items-end gap-1">
              {data.daily.map((d) => (
                <div key={d.date} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.date}: ${d.requests}회 · 오류 ${d.errors} · 토큰 ${fmtNum(d.promptTokens + d.completionTokens)}`}>
                  <div
                    className={`w-full max-w-7 rounded-t-md transition-colors ${d.errors > 0 && d.requests === d.errors ? "bg-danger/70" : "bg-accent/75"} group-hover:bg-accent`}
                    style={{ height: `${Math.max(d.requests > 0 ? 8 : 2, (d.requests / maxRequests) * 88)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[9px] text-muted/80">
              <span>{data.daily[0]?.date.slice(5)}</span>
              <span>{data.daily[Math.floor(data.daily.length / 2)]?.date.slice(5)}</span>
              <span>{data.daily[data.daily.length - 1]?.date.slice(5)}</span>
            </div>
          </div>

          <div className="mb-3 rounded-2xl border border-line/80 bg-canvas/60 p-3.5">
            <p className="mb-2 text-[12px] font-semibold">모델별</p>
            {data.byModel.length === 0 ? (
              <p className="text-[11.5px] text-muted">아직 사용 기록이 없습니다.</p>
            ) : (
              <div className="space-y-1.5">
                {data.byModel.map((m) => (
                  <div key={m.model} className="flex items-center gap-2 rounded-xl border border-line/70 bg-surface px-2.5 py-2 text-[11.5px]">
                    <span className="min-w-0 flex-1 truncate font-mono" title={m.model}>{m.model}</span>
                    <span className="shrink-0 text-muted">{m.requests}회{m.errors > 0 ? ` · 오류 ${m.errors}` : ""}</span>
                    <span className="hidden shrink-0 text-muted sm:inline">{fmtNum(m.promptTokens + m.completionTokens)} tok</span>
                    <span className="shrink-0 text-muted">{(m.avgMs / 1000).toFixed(1)}s</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-line/80 bg-canvas/60 p-3.5">
            <p className="mb-2 text-[12px] font-semibold">최근 요청</p>
            {data.recent.length === 0 ? (
              <p className="text-[11.5px] text-muted">기록이 없습니다.</p>
            ) : (
              <div className="max-h-[32vh] space-y-1 overflow-y-auto">
                {data.recent.map((r) => (
                  <div key={r.id} className="rounded-lg border border-line/70 bg-surface px-2.5 py-1.5 text-[10.5px]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium">{r.model}</span>
                      <span className="rounded bg-surface-2 px-1 text-[9px] text-muted">{r.source}</span>
                      {r.error ? <span className="truncate text-danger">오류: {r.error}</span> : null}
                      <span className="ml-auto shrink-0 font-mono text-muted">
                        {new Date(r.createdAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="mt-0.5 text-muted">
                      {fmtNum(r.promptTokens)} → {fmtNum(r.completionTokens)} tok · {(r.ms / 1000).toFixed(1)}s
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ---------------- Backups ---------------- */

type BackupInfo = { name: string; size: number; createdAt: string };

function fmtSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  if (bytes > 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${bytes}B`;
}

export function BackupPanel() {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [keep, setKeep] = useState(7);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/backups", { cache: "no-store" });
      const data = (await res.json()) as {
        backups?: BackupInfo[];
        settings?: { enabled: boolean; keep: number };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "백업 목록을 불러오지 못했습니다.");
      setBackups(data.backups ?? []);
      if (data.settings) {
        setEnabled(data.settings.enabled);
        setKeep(data.settings.keep);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "백업 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const saveSettings = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const settings = await patchSettings({ backups: { enabled, keep: Math.max(1, Math.min(60, Number(keep) || 7)) } });
      setEnabled(settings.backups.enabled);
      setKeep(settings.backups.keep);
      setMessage("백업 설정을 저장했습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/backups", { method: "POST" });
      const data = (await res.json()) as { backup?: BackupInfo; backups?: BackupInfo[]; error?: string };
      if (!res.ok || !data.backup) throw new Error(data.error ?? "백업을 만들지 못했습니다.");
      setBackups(data.backups ?? []);
      setMessage(`백업을 만들었습니다: ${data.backup.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "백업을 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (name: string) => {
    const ok = window.confirm(`백업 "${name}"으로 복원할까요?\n현재 대화·파일은 복원 전에 자동으로 한 번 더 백업됩니다.`);
    if (!ok) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/backups/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await res.json()) as {
        restored?: string;
        preBackup?: string;
        sessions?: number;
        messages?: number;
        uploads?: number;
        backups?: BackupInfo[];
        error?: string;
      };
      if (!res.ok || !data.restored) throw new Error(data.error ?? "복원하지 못했습니다.");
      if (data.backups) setBackups(data.backups);
      else void load();
      setMessage(`복원 완료: 대화 ${data.sessions ?? 0}개 · 메시지 ${data.messages ?? 0}개 · 업로드 ${data.uploads ?? 0}개 (복원 전 백업: ${data.preBackup ?? "-"})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "복원하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PanelTitle
        icon={<DatabaseIcon className="h-4 w-4" />}
        title="자동 백업 & 복원"
        desc="대화 DB와 업로드 파일을 tar.gz로 백업합니다. 매일 자동 백업(서버 실행 중)되며 원하는 시점으로 복원할 수 있습니다."
      />
      <div className="mb-4 rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
            매일 자동 백업
          </label>
          <label className="flex items-center gap-2 text-[12px]">
            보관 개수
            <input
              type="number"
              min={1}
              max={60}
              value={keep}
              onChange={(e) => setKeep(Number(e.target.value))}
              className="w-16 rounded-lg border border-line/80 bg-canvas/70 px-2 py-1 text-[12px] outline-none"
            />
            개
          </label>
          <div className="ml-auto flex gap-1.5">
            <button type="button" onClick={() => void saveSettings()} disabled={busy} className={btnClass}>
              설정 저장
            </button>
            <button type="button" onClick={() => void create()} disabled={busy} className={primaryBtnClass}>
              {busy ? "처리 중…" : "지금 백업"}
            </button>
          </div>
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
          백업 위치: <code>data/backups/</code> · 오래된 백업은 보관 개수를 넘으면 자동 삭제됩니다.
        </p>
        <StatusLine saved={message} error={error} />
      </div>

      <div className="rounded-2xl border border-line/80 bg-canvas/60 p-4">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[12.5px] font-semibold">백업 목록 ({backups.length})</p>
          <button type="button" onClick={() => void load()} className={btnClass}>
            <RefreshIcon className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            새로고침
          </button>
        </div>
        {loading ? <p className="text-xs text-muted">불러오는 중…</p> : null}
        {!loading && backups.length === 0 ? (
          <p className="px-1 py-4 text-center text-[11.5px] text-muted">백업이 없습니다. &quot;지금 백업&quot;을 눌러 만드세요.</p>
        ) : null}
        <div className="max-h-[46vh] space-y-1 overflow-y-auto">
          {backups.map((b) => (
            <div key={b.name} className="flex flex-wrap items-center gap-2 rounded-xl border border-line/70 bg-surface px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[11.5px] font-medium" title={b.name}>{b.name}</p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {new Date(b.createdAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {fmtSize(b.size)}
                </p>
              </div>
              <a href={`/api/backups/${encodeURIComponent(b.name)}`} className={btnClass}>
                다운로드
              </a>
              <button type="button" onClick={() => void restore(b.name)} disabled={busy} className={btnClass}>
                복원
              </button>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10.5px] text-muted">복원 후 화면을 새로고침하면 복원된 대화가 표시됩니다.</p>
      </div>
    </div>
  );
}
