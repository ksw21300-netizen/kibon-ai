"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePrompts } from "@/lib/prompt-store";
import { useSkills } from "@/lib/skill-store";
import LoopPanel from "./LoopPanel";
import PluginPanel from "./PluginPanel";
import SkillPanel from "./SkillPanel";
import {
  BookmarkIcon,
  CameraIcon,
  LoopIcon,
  MicIcon,
  PaperclipIcon,
  PluginIcon,
  SendIcon,
  SkillIcon,
  StopIcon,
  TrashIcon,
  XIcon,
} from "./icons";

type Attachment = {
  id: string;
  name: string;
  kind: "text" | "image";
  text?: string;
  url?: string;
  preview?: string;
  truncated?: boolean;
  size?: number;
};

type SharedDraft = {
  id: string;
  title: string;
  text: string;
  url: string;
  attachments: {
    kind: "text" | "image";
    name: string;
    text?: string;
    url?: string;
    preview?: string;
    truncated?: boolean;
    size?: number;
  }[];
  notes?: string[];
};

type SpeechRecognitionResultLike = { isFinal: boolean; 0: { transcript: string } };
type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechRecognitionResultLike };
};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

type Props = {
  sharedDraft?: SharedDraft | null;
  onSend: (content: string) => void;
  onQuickSend: (content: string) => void;
  onStop: () => void;
  streaming: boolean;
  disabled: boolean;
  modelSource?: string | null;
  onOpenSession?: (id: string) => void;
  onLoopsChanged?: () => void;
};

type PanelKind = "prompts" | "plugins" | "skills" | "loops";

const QUICK_ACTIONS: { label: string; build: (text: string) => string }[] = [
  { label: "영어로 번역", build: (t) => `다음 내용을 자연스러운 영어로 번역해줘:\n\n${t}` },
  { label: "3줄 요약", build: (t) => `다음 내용을 핵심만 3줄로 요약해줘:\n\n${t}` },
  { label: "이어서 쓰기", build: (t) => `다음 내용에 이어서 자연스럽게 계속 써줘:\n\n${t}` },
];

function buildContent(text: string, attachments: Attachment[]): string {
  const parts: string[] = [];
  if (text.trim()) parts.push(text.trim());
  for (const a of attachments) {
    if (a.kind === "image") parts.push(`![${a.name}](${a.url})`);
    else parts.push(`[첨부파일: ${a.name}]\n${a.text ?? ""}`);
  }
  return parts.join("\n\n");
}

export default function Composer({
  sharedDraft = null,
  onSend,
  onQuickSend,
  onStop,
  streaming,
  disabled,
  modelSource,
  onOpenSession,
  onLoopsChanged,
}: Props) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState<PanelKind | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<Attachment | null>(null);
  const [listening, setListening] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const loadedShareRef = useRef<string | null>(null);
  const prompts = usePrompts((s) => s.prompts);
  const addPrompt = usePrompts((s) => s.add);
  const removePrompt = usePrompts((s) => s.remove);
  const selectedSkills = useSkills((s) => s.selected);
  const removeSkill = useSkills((s) => s.remove);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  useEffect(() => {
    if (!streaming) ref.current?.focus();
  }, [streaming]);

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanelOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  const uploadFiles = useCallback(async (files: FileList | File[]) => {
    setUploadError(null);
    for (const file of Array.from(files)) {
      setUploading((n) => n + 1);
      try {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/attachments", { method: "POST", body: form });
        const data = (await res.json()) as {
          kind?: "text" | "image";
          name?: string;
          text?: string;
          preview?: string;
          truncated?: boolean;
          size?: number;
          url?: string;
          error?: string;
        };
        if (!res.ok || !data.kind) throw new Error(data.error ?? "파일을 올리지 못했습니다.");
        setAttachments((prev) => [
          ...prev,
          {
            id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()),
            name: data.name ?? file.name,
            kind: data.kind as "text" | "image",
            text: data.text,
            url: data.url,
            preview: data.preview,
            truncated: data.truncated,
            size: data.size,
          },
        ]);
      } catch (error) {
        setUploadError(error instanceof Error ? error.message : "파일을 올리지 못했습니다.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }, []);

  const captureScreen = useCallback(async () => {
    setUploadError(null);
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error("이 브라우저는 화면 캡처를 지원하지 않습니다.");
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      try {
        const video = document.createElement("video");
        video.srcObject = stream;
        video.muted = true;
        await video.play().catch(() => undefined);
        if (!video.videoWidth) {
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 1200);
            video.onloadedmetadata = () => {
              window.clearTimeout(timer);
              resolve();
            };
          });
        }
        const width = video.videoWidth || 1280;
        const height = video.videoHeight || 720;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("캡처 화면을 그리지 못했습니다.");
        ctx.drawImage(video, 0, 0, width, height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("캡처 이미지를 만들지 못했습니다.");
        const d = new Date();
        const p = (n: number) => String(n).padStart(2, "0");
        const name = `screenshot-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
        await uploadFiles([new File([blob], name, { type: "image/png" })]);
      } finally {
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      if (name !== "NotAllowedError" && name !== "AbortError") {
        setUploadError(error instanceof Error ? error.message : "화면 캡처에 실패했습니다.");
      }
    }
  }, [uploadFiles]);

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const w = window as SpeechWindow;
    const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognition) {
      setUploadError("이 브라우저는 음성 입력을 지원하지 않습니다. (Chrome/Edge/Safari 최신 버전 권장)");
      return;
    }
    try {
      const rec = new Recognition();
      rec.lang = "ko-KR";
      rec.interimResults = true;
      rec.continuous = false;
      const base = value;
      rec.onresult = (event) => {
        let finalText = "";
        let interimText = "";
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) finalText += result[0].transcript;
          else interimText += result[0].transcript;
        }
        setValue(`${base}${finalText}${interimText}`);
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
        ref.current?.focus();
      };
      rec.onerror = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setUploadError(null);
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      setUploadError("음성 입력을 시작하지 못했습니다.");
    }
  };

  const canSend = !disabled && !streaming && uploading === 0 && (value.trim().length > 0 || attachments.length > 0);

  // Load a draft shared from another app (PWA share target)
  useEffect(() => {
    if (!sharedDraft || loadedShareRef.current === sharedDraft.id) return;
    loadedShareRef.current = sharedDraft.id;
    const parts: string[] = [];
    if (sharedDraft.text) parts.push(sharedDraft.text);
    if (sharedDraft.url && !parts.join(" ").includes(sharedDraft.url)) parts.push(sharedDraft.url);
    if (parts.length === 0 && sharedDraft.title) parts.push(sharedDraft.title);
    const timer = window.setTimeout(() => {
      setValue(parts.join("\n"));
      setAttachments(
        (sharedDraft.attachments ?? []).map((a, i) => ({
          id: `share-${sharedDraft.id}-${i}`,
          name: a.name,
          kind: a.kind,
          text: a.kind === "text" ? a.text : undefined,
          url: a.kind === "image" ? a.url : undefined,
          preview: a.preview,
          truncated: a.truncated,
          size: a.size,
        })),
      );
      if (sharedDraft.notes?.length) setUploadError(sharedDraft.notes.join(" · "));
      ref.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sharedDraft]);

  // Screen capture shortcut: Cmd/Ctrl+Shift+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void captureScreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [captureScreen]);

  // Clipboard image paste when focus is outside the textarea
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)
      ) {
        return;
      }
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) void uploadFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadFiles]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);


  const submit = () => {
    if (!canSend) return;
    onSend(buildContent(value, attachments));
    setValue("");
    setAttachments([]);
    setUploadError(null);
    setPanelOpen(null);
  };

  const runQuickAction = (build: (t: string) => string) => {
    const text = value.trim();
    if (!text) return;
    onQuickSend(build(text));
    setValue("");
    setPanelOpen(null);
  };

  return (
    <div className="relative bg-gradient-to-t from-canvas via-canvas/95 to-transparent px-4 pb-5 pt-2 sm:px-6">
      <div className="mx-auto w-full max-w-[792px]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files.length) void uploadFiles(e.dataTransfer.files);
          }}
          className={`relative rounded-[26px] border bg-surface/95 p-2.5 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.28)] backdrop-blur-xl transition-all ${
            dragOver
              ? "border-accent ring-4 ring-accent/15"
              : "border-line/80 focus-within:border-accent/35 focus-within:ring-[3px] focus-within:ring-accent/[0.08]"
          }`}
        >
          {/* composer panels: prompts / plugins / skills / loops */}
          {panelOpen ? (
            <>
              <button
                type="button"
                aria-label="패널 닫기"
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setPanelOpen(null)}
              />
              <div
                className={`fade-up absolute bottom-full left-0 z-20 mb-3 rounded-2xl border border-line/80 bg-surface/95 p-3.5 shadow-[0_24px_70px_-20px_rgba(0,0,0,0.35)] backdrop-blur-xl ${
                  panelOpen === "prompts"
                    ? "w-[min(23rem,calc(100vw-2rem))]"
                    : panelOpen === "plugins"
                      ? "w-[min(28rem,calc(100vw-2rem))]"
                      : panelOpen === "skills"
                        ? "w-[min(27rem,calc(100vw-2rem))]"
                        : "w-[min(29rem,calc(100vw-2rem))]"
                } ${panelOpen === "prompts" ? "" : "max-h-[min(72vh,36rem)] overflow-y-auto"}`}
              >
                {panelOpen === "prompts" ? (
                  <>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">빠른 작업</p>
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {QUICK_ACTIONS.map((a) => (
                        <button
                          key={a.label}
                          type="button"
                          disabled={!value.trim()}
                          title={value.trim() ? "입력창의 내용으로 실행" : "입력창에 내용을 먼저 입력하세요"}
                          onClick={() => runQuickAction(a.build)}
                          className="rounded-lg border border-line/80 bg-surface px-2.5 py-1 text-xs transition-colors hover:border-ink/20 hover:bg-surface-2 disabled:opacity-40"
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>

                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">저장한 프롬프트</p>
                      <button
                        type="button"
                        disabled={!value.trim()}
                        onClick={() => addPrompt(value)}
                        className="rounded-md px-1.5 py-0.5 text-[11px] text-accent transition-colors hover:bg-surface-2 disabled:opacity-40"
                      >
                        + 현재 입력 저장
                      </button>
                    </div>
                    {prompts.length === 0 ? (
                      <p className="px-1 py-2 text-xs text-muted">
                        자주 쓰는 문장을 입력창에 쓰고 &quot;현재 입력 저장&quot;을 누르면 여기에 쌓입니다.
                      </p>
                    ) : (
                      <ul className="max-h-48 space-y-0.5 overflow-y-auto">
                        {prompts.map((p) => (
                          <li key={p.id} className="group flex items-center gap-1">
                            <button
                              type="button"
                              title={p.text}
                              onClick={() => {
                                setValue(p.text);
                                setPanelOpen(null);
                                ref.current?.focus();
                              }}
                              className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-2"
                            >
                              {p.title}
                            </button>
                            <button
                              type="button"
                              title="프롬프트 삭제"
                              aria-label="프롬프트 삭제"
                              onClick={() => removePrompt(p.id)}
                              className="rounded-md p-1 text-muted opacity-0 transition-all hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
                            >
                              <TrashIcon className="h-3 w-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : panelOpen === "plugins" ? (
                  <PluginPanel />
                ) : panelOpen === "skills" ? (
                  <SkillPanel />
                ) : (
                  <LoopPanel
                    modelSource={modelSource}
                    onLoopsChanged={onLoopsChanged}
                    onOpenSession={(id) => {
                      setPanelOpen(null);
                      onOpenSession?.(id);
                    }}
                  />
                )}
              </div>
            </>
          ) : null}

          {/* attachments */}
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-1.5 pb-1.5 pt-0.5">
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-xl border border-line/80 bg-canvas/70 px-2.5 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    title="첨부 미리보기"
                    onClick={() => setPreview(a)}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    {a.kind === "image" && a.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt={a.name} className="h-5 w-5 rounded-md object-cover" />
                    ) : (
                      <PaperclipIcon className="h-3 w-3 shrink-0 text-muted" />
                    )}
                    <span className="truncate">{a.name}</span>
                    {a.truncated ? <span className="shrink-0 text-[9px] text-muted">(일부)</span> : null}
                  </button>
                  <button
                    type="button"
                    title="첨부 삭제"
                    aria-label={`${a.name} 첨부 삭제`}
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                    className="text-muted hover:text-ink"
                  >
                    <XIcon className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {uploading > 0 ? <p className="px-2 pb-1 text-[11px] text-muted">파일 읽는 중…</p> : null}
          {uploadError ? <p className="px-2 pb-1 text-[11px] text-danger">{uploadError}</p> : null}
          {listening ? <p className="px-2 pb-1 text-[11px] text-accent">🎙 음성 듣는 중… 다시 누르면 중지</p> : null}
          {selectedSkills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-1.5 pb-1.5 pt-0.5">
              {selectedSkills.map((skill) => (
                <span
                  key={skill.id}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-xl border border-accent/30 bg-accent/[0.07] px-2.5 py-1 text-[11px]"
                >
                  <SkillIcon className="h-3 w-3 shrink-0 text-accent" />
                  <span className="truncate">{skill.name}</span>
                  <button
                    type="button"
                    title="스킬 해제"
                    aria-label={`${skill.name} 스킬 해제`}
                    onClick={() => removeSkill(skill.id)}
                    className="text-muted hover:text-ink"
                  >
                    <XIcon className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            ref={ref}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files ?? []);
              if (files.length > 0) {
                e.preventDefault();
                void uploadFiles(files);
              }
            }}
            rows={1}
            placeholder={disabled ? "먼저 모델을 선택하세요" : "메시지를 입력하세요… (파일은 끌어다 놓아도 됩니다)"}
            className="max-h-[220px] min-h-[44px] w-full resize-none bg-transparent px-2.5 py-2.5 text-[0.9375rem] leading-relaxed outline-none placeholder:text-muted/75"
          />

          <div className="flex items-center justify-between px-1 pt-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-0.5">
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files?.length) void uploadFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                title="파일 첨부 (문서·텍스트·이미지)"
                aria-label="파일 첨부"
                onClick={() => fileRef.current?.click()}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <PaperclipIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={listening ? "음성 입력 중지" : "음성 입력 (한국어)"}
                aria-label="음성 입력"
                aria-pressed={listening}
                onClick={toggleVoice}
                className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors hover:bg-surface-2 hover:text-ink ${
                  listening ? "bg-accent/10 text-accent" : "text-muted"
                }`}
              >
                <MicIcon className={`h-4 w-4 ${listening ? "animate-pulse" : ""}`} />
              </button>
              <button
                type="button"
                title="화면 캡처 (⌘⇧S)"
                aria-label="화면 캡처"
                onClick={() => void captureScreen()}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <CameraIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="프롬프트 라이브러리"
                aria-label="프롬프트 라이브러리"
                aria-pressed={panelOpen === "prompts"}
                onClick={() => setPanelOpen((o) => (o === "prompts" ? null : "prompts"))}
                className={`flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs transition-colors hover:bg-surface-2 hover:text-ink ${
                  panelOpen === "prompts" ? "bg-surface-2 text-ink" : "text-muted"
                }`}
              >
                <BookmarkIcon className="h-3.5 w-3.5" />
                프롬프트
              </button>
              <button
                type="button"
                title="로컬 MCP 플러그인"
                aria-label="플러그인"
                aria-pressed={panelOpen === "plugins"}
                onClick={() => setPanelOpen((o) => (o === "plugins" ? null : "plugins"))}
                className={`flex h-8 items-center gap-1.5 rounded-xl px-2 text-[11px] transition-colors hover:bg-surface-2 hover:text-ink ${
                  panelOpen === "plugins" ? "bg-surface-2 text-ink" : "text-muted"
                }`}
              >
                <PluginIcon className="h-3.5 w-3.5" />
                플러그인
              </button>
              <button
                type="button"
                title="스킬 (SKILL.md)"
                aria-label="스킬"
                aria-pressed={panelOpen === "skills"}
                onClick={() => setPanelOpen((o) => (o === "skills" ? null : "skills"))}
                className={`flex h-8 items-center gap-1.5 rounded-xl px-2 text-[11px] transition-colors hover:bg-surface-2 hover:text-ink ${
                  panelOpen === "skills" ? "bg-surface-2 text-ink" : "text-muted"
                }`}
              >
                <SkillIcon className="h-3.5 w-3.5" />
                스킬
                {selectedSkills.length > 0 ? (
                  <span className="rounded-full bg-accent/15 px-1.5 text-[10px] font-medium text-accent">
                    {selectedSkills.length}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                title="자동 실행 루프"
                aria-label="루프"
                aria-pressed={panelOpen === "loops"}
                onClick={() => setPanelOpen((o) => (o === "loops" ? null : "loops"))}
                className={`flex h-8 items-center gap-1.5 rounded-xl px-2 text-[11px] transition-colors hover:bg-surface-2 hover:text-ink ${
                  panelOpen === "loops" ? "bg-surface-2 text-ink" : "text-muted"
                }`}
              >
                <LoopIcon className="h-3.5 w-3.5" />
                루프
              </button>
            </div>

            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                title="생성 중지"
                aria-label="생성 중지"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink text-canvas transition-all hover:opacity-90 active:scale-95"
              >
                <StopIcon className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                title="전송"
                aria-label="전송"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-[0_8px_20px_-10px_var(--accent)] transition-all hover:brightness-105 active:scale-95 disabled:opacity-30 disabled:shadow-none"
              >
                <SendIcon className="h-4 w-4" />
              </button>
            )}
          </div>
        </form>
        {preview ? (
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setPreview(null)} aria-hidden />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="첨부 미리보기"
              className="fade-up relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line/80 bg-surface shadow-[0_40px_120px_-30px_rgba(0,0,0,0.55)]"
            >
              <div className="flex items-center gap-2 border-b border-line/70 px-4 py-3">
                <PaperclipIcon className="h-3.5 w-3.5 text-muted" />
                <p className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{preview.name}</p>
                {preview.size ? (
                  <span className="shrink-0 text-[10px] text-muted">{Math.max(1, Math.round(preview.size / 1024))}KB</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  aria-label="미리보기 닫기"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-auto p-4">
                {preview.kind === "image" && preview.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview.url} alt={preview.name} className="mx-auto max-h-[62vh] rounded-xl object-contain" />
                ) : (
                  <>
                    {preview.truncated ? (
                      <p className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-700 dark:text-amber-400">
                        문서가 길어 앞부분만 첨부되었습니다. (최대 20만 자)
                      </p>
                    ) : null}
                    <pre className="max-h-[62vh] overflow-auto whitespace-pre-wrap rounded-xl border border-line/70 bg-canvas/60 p-3 font-mono text-[11px] leading-relaxed">
                      {preview.preview || preview.text || "(내용 없음)"}
                    </pre>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}
        <p className="mt-2.5 text-center text-[10.5px] tracking-[0.01em] text-muted/80">
          Enter 전송 <span className="mx-1 text-muted/40">·</span> Shift+Enter 줄바꿈{" "}
          <span className="mx-1 text-muted/40">·</span> ⌘⇧S 화면 캡처{" "}
          <span className="mx-1 text-muted/40">·</span> 파일 붙여넣기/드래그{" "}
          <span className="mx-1 text-muted/40">·</span> 대화는 이 컴퓨터에만 저장됩니다
        </p>
      </div>
    </div>
  );
}
