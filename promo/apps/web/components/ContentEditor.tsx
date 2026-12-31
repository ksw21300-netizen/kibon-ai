"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, RefreshCw, Save, Send, Sparkles, Trash2, Wand2 } from "lucide-react";
import type { ContentItem, ContentMeta, SlideSpec } from "@/lib/types";

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) || `요청 실패 (${res.status})`);
  return data;
}

export default function ContentEditor({ content }: { content: ContentItem }) {
  const router = useRouter();
  const [title, setTitle] = useState(content.title);
  const [body, setBody] = useState(content.body);
  const [hashtags, setHashtags] = useState(content.hashtags.join(", "));
  const [meta, setMeta] = useState<ContentMeta>(content.meta ?? {});
  const [busy, setBusy] = useState<string>("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const metaAny = meta as Record<string, unknown>;
  const slides: SlideSpec[] = Array.isArray(meta.slides) ? meta.slides : [];
  const seo = meta.seo;

  function updateSlide(i: number, key: "badge" | "headline" | "sub", value: string) {
    const next = slides.map((s, idx) => (idx === i ? { ...s, [key]: value } : s));
    setMeta((m) => ({ ...m, slides: next }));
  }

  async function save(silent = false) {
    setBusy("save");
    setErr("");
    if (!silent) setMsg("");
    try {
      await api(`/api/contents/${content.id}`, "PATCH", {
        title,
        body,
        hashtags: hashtags.split(",").map((h) => h.trim().replace(/^#/, "")).filter(Boolean),
        meta,
      });
      setMsg("저장되었습니다. AI 검수도 다시 돌았습니다.");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function action(name: string) {
    setBusy(name);
    setErr("");
    setMsg("");
    try {
      if (name === "save") {
        await save();
        return;
      }
      if (name === "publish") {
        await api(`/api/contents/${content.id}`, "PATCH", {
          title,
          body,
          hashtags: hashtags.split(",").map((h) => h.trim().replace(/^#/, "")).filter(Boolean),
          meta,
        }).catch(() => undefined);
        const data = await api("/api/publish", "POST", { contentId: content.id, mode: "auto" });
        const outcome = data.outcome as { ok?: boolean; mode?: string; error?: string };
        if (outcome.ok === false) throw new Error(outcome.error || "발행에 실패했습니다.");
        setMsg(outcome.mode === "preview" ? "미리보기 발행 완료 — 실제 계정을 연결하면 해당 채널로 게시됩니다." : "실제 채널 발행 완료!");
      } else if (name === "delete") {
        await api(`/api/contents/${content.id}/action`, "POST", { action: "delete" });
        router.push("/studio");
        return;
      } else {
        await api(`/api/contents/${content.id}`, "PATCH", {
          title,
          body,
          hashtags: hashtags.split(",").map((h) => h.trim().replace(/^#/, "")).filter(Boolean),
          meta,
        }).catch(() => undefined);
        await api(`/api/contents/${content.id}/action`, "POST", { action: name });
        if (name === "approve") setMsg("승인되었습니다. 배포 센터에서 발행할 수 있습니다.");
        if (name === "autofix") setMsg("자동 수정이 적용되었습니다. 검수 결과를 확인하세요.");
        if (name === "review") setMsg("AI 재검수가 완료되었습니다.");
        if (name === "regenerate") setMsg("반대 변형으로 다시 생성했습니다.");
      }
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function copyAll() {
    const tags = hashtags
      .split(",")
      .map((h) => `#${h.trim().replace(/^#/, "")}`)
      .filter((h) => h.length > 1)
      .join(" ");
    await navigator.clipboard.writeText(`${title}\n\n${body}${tags ? `\n\n${tags}` : ""}`);
    setMsg("제목·본문·해시태그를 클립보드에 복사했습니다.");
  }

  const isApproved = content.status === "approved" || content.status === "published";

  return (
    <div className="space-y-4">
      <div className="card p-4 md:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => action("review")} disabled={!!busy}>
            <RefreshCw size={13} className={busy === "review" ? "animate-spin" : ""} /> AI 재검수
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => action("autofix")} disabled={!!busy}>
            <Wand2 size={13} /> 자동 수정
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => action("regenerate")} disabled={!!busy}>
            <Sparkles size={13} /> {busy === "regenerate" ? "재생성 중…" : `변형 ${content.variant === "A" ? "B" : "A"} 재생성`}
          </button>
          <div className="mx-1 hidden h-5 w-px bg-line md:block" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={copyAll}>
            <Copy size={13} /> 복사
          </button>
          <a className="btn btn-ghost btn-sm" href={`/api/export?contentId=${content.id}`}>
            ZIP 내보내기
          </a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => action("delete")} disabled={!!busy}>
            <Trash2 size={13} /> 삭제
          </button>
          <div className="ml-auto flex items-center gap-2">
            {content.status !== "published" && (
              <button
                type="button"
                className={`btn btn-sm ${isApproved ? "btn-ghost" : "btn-outline"}`}
                onClick={() => action(isApproved ? "unapprove" : "approve")}
                disabled={!!busy}
              >
                <Check size={13} /> {isApproved ? "승인 해제" : "승인하기"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => action("publish")}
              disabled={!!busy}
            >
              <Send size={13} /> {busy === "publish" ? "발행 중…" : content.status === "published" ? "다시 발행" : "발행하기"}
            </button>
          </div>
        </div>

        <div>
          <label className="label">제목</label>
          <input className="input text-[15px] font-bold" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="mt-1 text-right text-[11px] text-muted">{title.length}자</div>
        </div>

        <div className="mt-3">
          <label className="label">본문</label>
          <textarea
            className="textarea min-h-[480px] font-[inherit] text-[14px] leading-[1.8]"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="mt-1 flex justify-between text-[11px] text-muted">
            <span>직접 수정한 뒤 저장하면 AI 검수가 다시 실행됩니다.</span>
            <span>{body.replace(/\s/g, "").length}자 (공백 제외)</span>
          </div>
        </div>

        <div className="mt-3">
          <label className="label">해시태그 (콤마로 구분, # 없이)</label>
          <input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
        </div>

        {/* 채널별 메타 편집 */}
        {slides.length > 0 && (
          <div className="mt-5 rounded-xl border border-line bg-surface2/50 p-4">
            <div className="mb-2 text-xs font-extrabold text-muted">카드 이미지 문구 (생성된 카드는 ‘재생성’ 시 새 문구로 다시 만들어집니다)</div>
            <div className="space-y-2.5">
              {slides.map((s, i) => (
                <div key={i} className="grid gap-2 md:grid-cols-[90px_1fr_1fr]">
                  <input className="input" value={s.badge ?? ""} onChange={(e) => updateSlide(i, "badge", e.target.value)} placeholder="배지" />
                  <input className="input" value={s.headline} onChange={(e) => updateSlide(i, "headline", e.target.value)} placeholder="헤드라인" />
                  <input className="input" value={s.sub ?? ""} onChange={(e) => updateSlide(i, "sub", e.target.value)} placeholder="서브 문구" />
                </div>
              ))}
            </div>
          </div>
        )}

        {content.channel === "youtube" && (
          <div className="mt-5 space-y-3 rounded-xl border border-line bg-surface2/50 p-4">
            <div className="text-xs font-extrabold text-muted">유튜브 메타데이터</div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="label">썸네일 문구</label>
                <input
                  className="input"
                  value={(metaAny.thumbnailText as string) ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, thumbnailText: e.target.value }))}
                />
              </div>
              <div>
                <label className="label">고정댓글</label>
                <input
                  className="input"
                  value={(metaAny.pinnedComment as string) ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, pinnedComment: e.target.value }))}
                />
              </div>
              <div className="md:col-span-2">
                <label className="label">설명란</label>
                <textarea
                  className="textarea"
                  rows={5}
                  value={(metaAny.description as string) ?? ""}
                  onChange={(e) => setMeta((m) => ({ ...m, description: e.target.value }))}
                />
              </div>
            </div>
          </div>
        )}

        {seo && (
          <div className="mt-5 space-y-3 rounded-xl border border-line bg-surface2/50 p-4">
            <div className="text-xs font-extrabold text-muted">구글 SEO 메타 (JSON-LD는 자동 생성됨)</div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="label">메타 타이틀</label>
                <input
                  className="input"
                  value={seo.metaTitle}
                  onChange={(e) => setMeta((m) => ({ ...m, seo: { ...seo, metaTitle: e.target.value } }))}
                />
              </div>
              <div>
                <label className="label">슬러그</label>
                <input
                  className="input"
                  value={seo.slug}
                  onChange={(e) => setMeta((m) => ({ ...m, seo: { ...seo, slug: e.target.value } }))}
                />
              </div>
              <div className="md:col-span-2">
                <label className="label">메타 설명</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={seo.metaDescription}
                  onChange={(e) => setMeta((m) => ({ ...m, seo: { ...seo, metaDescription: e.target.value } }))}
                />
              </div>
            </div>
          </div>
        )}

        {err && <div className="mt-3 rounded-lg bg-[#fdeaea] px-3 py-2 text-sm font-semibold text-danger">{err}</div>}
        {msg && <div className="mt-3 rounded-lg bg-[#e2f7f3] px-3 py-2 text-sm font-semibold text-ok">{msg}</div>}

        <div className="mt-4 flex items-center gap-2">
          <button type="button" className="btn btn-dark" onClick={() => save()} disabled={!!busy}>
            {busy === "save" ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />} 저장 + 재검수
          </button>
          <span className="text-xs text-muted">발행은 상단 ‘발행하기’ 버튼. 자동 운영 모드에 따라 실제 채널 또는 미리보기로 게시됩니다.</span>
        </div>
      </div>
    </div>
  );
}
