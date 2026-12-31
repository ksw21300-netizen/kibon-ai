"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus, RefreshCw, Send, Sparkles, Check, X, Upload } from "lucide-react";
import { PRIMARY_CHANNELS, CHANNEL_LABEL } from "@/lib/clientConstants";
import type { Asset, ChannelId } from "@/lib/types";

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

function Spinner() {
  return <Loader2 size={14} className="animate-spin" />;
}

/* ---------------- clients ---------------- */

export function SwitchClientButton({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api("/api/select-client", "POST", { clientId });
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : null} 이 고객사로 전환
    </button>
  );
}

export function NewClientForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({
    name: "",
    industry: "",
    region: "",
    website: "",
    targetAudience: "",
    brandTone: "",
    description: "",
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        <Plus size={16} /> 새 고객사 추가
      </button>
    );
  }

  return (
    <form
      className="card w-full p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          await api("/api/clients", "POST", form);
          setOpen(false);
          setForm({ name: "", industry: "", region: "", website: "", targetAudience: "", brandTone: "", description: "" });
          router.refresh();
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : String(e2));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="section-title">새 고객사(브랜드) 등록</div>
        <button type="button" className="text-xs font-bold text-muted" onClick={() => setOpen(false)}>
          닫기
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label">고객사 / 브랜드명 *</label>
          <input className="input" required value={form.name} onChange={set("name")} placeholder="예: 청귤하루" />
        </div>
        <div>
          <label className="label">업종</label>
          <input className="input" value={form.industry} onChange={set("industry")} placeholder="예: 식품 · 수제청" />
        </div>
        <div>
          <label className="label">지역</label>
          <input className="input" value={form.region} onChange={set("region")} placeholder="예: 제주" />
        </div>
        <div>
          <label className="label">웹사이트 / 스토어 URL</label>
          <input className="input" value={form.website} onChange={set("website")} placeholder="https://" />
        </div>
        <div className="md:col-span-2">
          <label className="label">타깃 고객</label>
          <input className="input" value={form.targetAudience} onChange={set("targetAudience")} placeholder="예: 홈카페를 즐기는 2030, 아이 간식 음료를 찾는 학부모" />
        </div>
        <div className="md:col-span-2">
          <label className="label">브랜드 톤 / 말투</label>
          <textarea className="textarea" rows={2} value={form.brandTone} onChange={set("brandTone")} placeholder="예: 다정하고 담백한 톤. 과장 없이 구체적으로." />
        </div>
        <div className="md:col-span-2">
          <label className="label">브랜드 소개</label>
          <textarea className="textarea" rows={2} value={form.description} onChange={set("description")} />
        </div>
      </div>
      {err && <div className="mt-3 text-sm font-semibold text-danger">{err}</div>}
      <div className="mt-4 flex gap-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? <Spinner /> : <Plus size={15} />} 등록하고 전환
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
    </form>
  );
}

/* ---------------- assets ---------------- */

export function NewAssetForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ name: "", category: "", price: "", description: "", keywords: "" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        <Plus size={16} /> 새 상품 등록
      </button>
    );
  }
  return (
    <form
      className="card w-full p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          const data = await api("/api/assets", "POST", {
            name: form.name,
            category: form.category,
            price: form.price,
            description: form.description,
            keywords: form.keywords.split(",").map((s) => s.trim()).filter(Boolean),
          });
          const asset = data.asset as Asset;
          router.push(`/assets/${asset.id}`);
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : String(e2));
          setBusy(false);
        }
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="section-title">새 상품 등록</div>
        <button type="button" className="text-xs font-bold text-muted" onClick={() => setOpen(false)}>
          닫기
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label">상품명 *</label>
          <input className="input" required value={form.name} onChange={set("name")} placeholder="예: 제주 청귤 수제청 500g" />
        </div>
        <div>
          <label className="label">카테고리</label>
          <input className="input" value={form.category} onChange={set("category")} placeholder="예: 수제청/홈카페 음료" />
        </div>
        <div>
          <label className="label">가격</label>
          <input className="input" value={form.price} onChange={set("price")} placeholder="예: 19,900원" />
        </div>
        <div>
          <label className="label">핵심 키워드 (콤마로 구분)</label>
          <input className="input" value={form.keywords} onChange={set("keywords")} placeholder="제주 청귤 수제청, 청귤청, 수제청 추천" />
        </div>
        <div className="md:col-span-2">
          <label className="label">상품 설명</label>
          <textarea className="textarea" rows={3} value={form.description} onChange={set("description")} />
        </div>
      </div>
      {err && <div className="mt-3 text-sm font-semibold text-danger">{err}</div>}
      <div className="mt-4 flex gap-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? <Spinner /> : <Plus size={15} />} 등록하고 Content DNA 편집
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
    </form>
  );
}

export function AssetEditor({ asset }: { asset: Asset }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [form, setForm] = useState({
    name: asset.name,
    price: asset.price,
    category: asset.category,
    description: asset.description,
    ingredients: asset.ingredients,
    target: asset.target,
    usps: asset.usps.join("\n"),
    facts: asset.facts.join("\n"),
    keywords: asset.keywords.join("\n"),
    forbidden: asset.forbidden.join("\n"),
    proof: asset.proof.join("\n"),
    links: asset.links.join("\n"),
  });
  const [images, setImages] = useState<string[]>(asset.images);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const toLines = (s: string) => s.split("\n").map((x) => x.replace(/^[-•]\s*/, "").trim()).filter(Boolean);

  async function save() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await api(`/api/assets/${asset.id}`, "PATCH", {
        name: form.name,
        price: form.price,
        category: form.category,
        description: form.description,
        ingredients: form.ingredients,
        target: form.target,
        usps: toLines(form.usps),
        facts: toLines(form.facts),
        keywords: toLines(form.keywords),
        forbidden: toLines(form.forbidden),
        proof: toLines(form.proof),
        links: toLines(form.links),
        images,
      });
      setMsg("저장되었습니다. 다음 생성부터 새 Content DNA가 적용됩니다.");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || "업로드 실패");
      setImages((prev) => [...prev, data.url as string]);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="card p-5 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="section-title">Content DNA</div>
          <div className="mt-0.5 text-xs text-muted">AI가 쓰는 유일한 사실 근거입니다. 정확할수록 결과물이 좋아집니다.</div>
        </div>
        <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-extrabold text-accent">버전 관리</span>
      </div>

      <div className="mb-5">
        <label className="label">상품 사진 ({images.length}장)</label>
        <div className="flex flex-wrap gap-2.5">
          {images.map((img, i) => (
            <div key={img + i} className="group relative h-20 w-20 overflow-hidden rounded-xl border border-line bg-surface2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt={`상품 사진 ${i + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                className="absolute right-1 top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white group-hover:flex"
                aria-label="사진 삭제"
              >
                <X size={11} />
              </button>
            </div>
          ))}
          <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line bg-surface2 text-[11px] font-bold text-muted hover:border-accent hover:text-accent">
            {uploading ? <Spinner /> : <Upload size={16} />}
            사진 추가
            <input type="file" accept="image/*" className="hidden" onChange={upload} />
          </label>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="label">상품명 *</label>
          <input className="input" value={form.name} onChange={set("name")} />
        </div>
        <div>
          <label className="label">가격</label>
          <input className="input" value={form.price} onChange={set("price")} />
        </div>
        <div>
          <label className="label">카테고리</label>
          <input className="input" value={form.category} onChange={set("category")} />
        </div>
        <div className="md:col-span-2">
          <label className="label">상품 설명</label>
          <textarea className="textarea" rows={4} value={form.description} onChange={set("description")} />
        </div>
        <div className="md:col-span-2">
          <label className="label">원재료 / 구성</label>
          <input className="input" value={form.ingredients} onChange={set("ingredients")} />
        </div>
        <div>
          <label className="label">USP — 차별점 (한 줄에 하나)</label>
          <textarea className="textarea" rows={4} value={form.usps} onChange={set("usps")} />
        </div>
        <div>
          <label className="label">사실 정보 (가격·용량·보관·성분 등, 한 줄에 하나)</label>
          <textarea className="textarea" rows={4} value={form.facts} onChange={set("facts")} />
        </div>
        <div>
          <label className="label">핵심 키워드 (한 줄에 하나)</label>
          <textarea className="textarea" rows={4} value={form.keywords} onChange={set("keywords")} />
        </div>
        <div>
          <label className="label">금지 표현 (한 줄에 하나)</label>
          <textarea className="textarea" rows={4} value={form.forbidden} onChange={set("forbidden")} />
        </div>
        <div>
          <label className="label">실적·후기·근거 (한 줄에 하나)</label>
          <textarea className="textarea" rows={4} value={form.proof} onChange={set("proof")} />
        </div>
        <div>
          <label className="label">추천 대상</label>
          <textarea className="textarea" rows={2} value={form.target} onChange={set("target")} />
          <label className="label mt-3">링크 (한 줄에 하나)</label>
          <textarea className="textarea" rows={2} value={form.links} onChange={set("links")} />
        </div>
      </div>

      {err && <div className="mt-3 text-sm font-semibold text-danger">{err}</div>}
      {msg && <div className="mt-3 text-sm font-semibold text-ok">{msg}</div>}
      <div className="mt-5 flex items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? <Spinner /> : <Check size={15} />} Content DNA 저장
        </button>
      </div>
    </div>
  );
}

export function CreateCampaignButton({
  assetId,
  label = "이 상품으로 캠페인 만들기",
  className = "btn btn-primary",
}: {
  assetId: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const data = await api("/api/campaigns", "POST", { assetId });
            const campaign = data.campaign as { id: string };
            router.push(`/campaigns/${campaign.id}`);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={15} />} {busy ? "캠페인 준비 중…" : label}
      </button>
      {err && <span className="text-xs font-semibold text-danger">{err}</span>}
    </span>
  );
}

/* ---------------- campaigns ---------------- */

export function NewCampaignForm({ assets }: { assets: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({
    assetId: assets[0]?.id ?? "",
    title: "",
    objective: "awareness",
    dailyTarget: 3,
    channels: [...PRIMARY_CHANNELS] as ChannelId[],
  });

  if (!assets.length) {
    return (
      <div className="card p-5 text-sm text-muted">
        먼저 상품을 등록하세요.{" "}
        <Link href="/assets" className="font-bold text-accent">
          상품·자산으로 이동 →
        </Link>
      </div>
    );
  }

  function toggleChannel(ch: ChannelId) {
    setForm((f) => ({
      ...f,
      channels: f.channels.includes(ch) ? f.channels.filter((c) => c !== ch) : [...f.channels, ch],
    }));
  }

  return (
    <form
      className="card p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          const data = await api("/api/campaigns", "POST", form);
          const campaign = data.campaign as { id: string };
          router.push(`/campaigns/${campaign.id}`);
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : String(e2));
          setBusy(false);
        }
      }}
    >
      <div className="section-title mb-3">새 캠페인 만들기</div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label">상품</label>
          <select className="input" value={form.assetId} onChange={(e) => setForm((f) => ({ ...f, assetId: e.target.value }))}>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">캠페인 이름</label>
          <input
            className="input"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="비워두면 상품명으로 자동 생성"
          />
        </div>
        <div>
          <label className="label">목표</label>
          <select
            className="input"
            value={form.objective}
            onChange={(e) => setForm((f) => ({ ...f, objective: e.target.value }))}
          >
            <option value="awareness">인지도 확산</option>
            <option value="sales">판매·구매 유도</option>
            <option value="leads">문의·예약 유도</option>
            <option value="reviews">리뷰·후기 확보</option>
          </select>
        </div>
        <div>
          <label className="label">자동 운영 하루 목표 (개)</label>
          <input
            type="number"
            min={1}
            max={12}
            className="input"
            value={form.dailyTarget}
            onChange={(e) => setForm((f) => ({ ...f, dailyTarget: Number(e.target.value) }))}
          />
        </div>
        <div className="md:col-span-2">
          <label className="label">채널</label>
          <div className="flex flex-wrap gap-2">
            {PRIMARY_CHANNELS.map((ch) => {
              const on = form.channels.includes(ch);
              return (
                <button
                  type="button"
                  key={ch}
                  onClick={() => toggleChannel(ch)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    on ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:border-ink"
                  }`}
                >
                  {on ? "✓ " : ""}
                  {CHANNEL_LABEL[ch]}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {err && <div className="mt-3 text-sm font-semibold text-danger">{err}</div>}
      <div className="mt-4">
        <button className="btn btn-primary" disabled={busy || !form.channels.length}>
          {busy ? <Spinner /> : <Sparkles size={15} />} 캠페인 생성 + 키워드·발행 플랜 자동 설계
        </button>
      </div>
    </form>
  );
}

export function CampaignStatusButton({ campaignId, status }: { campaignId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const next = status === "active" ? "paused" : "active";
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/campaigns/${campaignId}`, "PATCH", { status: next });
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : null} {status === "active" ? "일시정지" : "다시 운영"}
    </button>
  );
}

export function GenerateCampaignButton({ campaignId, plannedCount }: { campaignId: string; plannedCount: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy || plannedCount === 0}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await api("/api/generate", "POST", { campaignId, generatePlanned: true });
            router.refresh();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={15} />}
        {busy ? "AI가 쓰는 중…" : plannedCount ? `예정 플랜 ${Math.min(plannedCount, 16)}개 일괄 생성` : "생성할 플랜 없음"}
      </button>
      {err && <span className="text-xs font-semibold text-danger">{err}</span>}
    </span>
  );
}

export function GeneratePlanButton({ planId }: { planId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const data = await api("/api/generate", "POST", { planId });
            const content = data.content as { id: string };
            router.push(`/studio/${content.id}`);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={13} />} {busy ? "생성 중…" : "생성"}
      </button>
      {err && <span className="text-[11px] font-semibold text-danger">{err}</span>}
    </>
  );
}

export function QuickGenerate({ assets }: { assets: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [assetId, setAssetId] = useState(assets[0]?.id ?? "");
  const [channel, setChannel] = useState<ChannelId>("naver-blog");
  const [keyword, setKeyword] = useState("");
  const [angle, setAngle] = useState("후기형");
  return (
    <div className="card flex flex-col gap-3 p-4 md:flex-row md:items-end">
      <div className="md:w-52">
        <label className="label">상품</label>
        <select className="input" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="md:w-40">
        <label className="label">채널</label>
        <select className="input" value={channel} onChange={(e) => setChannel(e.target.value as ChannelId)}>
          {PRIMARY_CHANNELS.map((ch) => (
            <option key={ch} value={ch}>
              {CHANNEL_LABEL[ch]}
            </option>
          ))}
        </select>
      </div>
      <div className="md:w-36">
        <label className="label">앵글</label>
        <select className="input" value={angle} onChange={(e) => setAngle(e.target.value)}>
          {["후기형", "꿀팁형", "비교형", "Q&A형", "로컬형", "신제품 소식"].map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      <div className="flex-1">
        <label className="label">키워드 (선택)</label>
        <input className="input" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="비우면 상품 대표 키워드 사용" />
      </div>
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy || !assetId}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const data = await api("/api/generate", "POST", { assetId, channel, keyword: keyword || undefined, angle });
            const content = data.content as { id: string };
            router.push(`/studio/${content.id}`);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={15} />} {busy ? "AI 집필 중…" : "콘텐츠 생성"}
      </button>
      {err && <div className="text-xs font-semibold text-danger md:basis-full">{err}</div>}
    </div>
  );
}

/* ---------------- publish / actions ---------------- */

export function PublishButton({
  contentId,
  mode,
  label = "지금 발행",
  className = "btn btn-dark btn-sm",
}: {
  contentId: string;
  mode?: "preview" | "real" | "auto";
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const data = await api("/api/publish", "POST", { contentId, mode });
            const outcome = data.outcome as { ok?: boolean; error?: string };
            if (outcome && outcome.ok === false) setErr(outcome.error || "발행 실패");
            router.refresh();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Send size={13} />} {busy ? "발행 중…" : label}
      </button>
      {err && <span className="text-[11px] font-semibold text-danger">{err}</span>}
    </>
  );
}

export function ApproveButton({ contentId, status }: { contentId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const approved = status === "approved" || status === "published";
  return (
    <button
      type="button"
      className={`btn btn-sm ${approved ? "btn-ghost" : "btn-outline"}`}
      disabled={busy || status === "published"}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/contents/${contentId}/action`, "POST", { action: approved ? "unapprove" : "approve" });
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : <Check size={13} />} {status === "published" ? "발행됨" : approved ? "승인 해제" : "승인"}
    </button>
  );
}

export function RunAutoButton({ className = "btn btn-outline btn-sm" }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await api("/api/auto", "POST", { action: "run" });
            router.refresh();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={14} />} {busy ? "자동 작업 실행 중…" : "지금 1회 실행"}
      </button>
      {err && <span className="text-[11px] font-semibold text-danger">{err}</span>}
    </>
  );
}

export function PublishAllButton({ campaignId, count }: { campaignId: string; count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      <button
        type="button"
        className="btn btn-dark btn-sm"
        disabled={busy || count === 0}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await api("/api/publish", "POST", { campaignId, allApproved: true });
            router.refresh();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Send size={13} />} 승인된 콘텐츠 {count}개 발행
      </button>
      {err && <span className="text-[11px] font-semibold text-danger">{err}</span>}
    </>
  );
}

export function RetryButton({ publicationId }: { publicationId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/publications/${publicationId}/retry`, "POST", {});
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : <RefreshCw size={12} />} 재시도
    </button>
  );
}

export function RefreshMetricsButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api("/api/metrics/refresh", "POST", {});
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner /> : <RefreshCw size={13} />} {busy ? "갱신 중…" : "시뮬레이션 지표 갱신"}
    </button>
  );
}
