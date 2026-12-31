import { Bookmark, Heart, MessageCircle, Repeat2, Send, ThumbsUp } from "lucide-react";
import type { ContentItem } from "@/lib/types";
import { CHANNEL_SPECS, channelName } from "@/lib/channels";
import { ChannelBadge, Thumb } from "./ui";

function HashTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-x-1.5 gap-y-1 text-[12.5px] font-semibold text-[#2f6db5]">
      {tags.map((t) => (
        <span key={t}>#{t.replace(/^#/, "")}</span>
      ))}
    </div>
  );
}

function PhoneFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[400px] overflow-hidden rounded-[28px] border border-line bg-white shadow-[0_18px_40px_rgba(23,22,20,0.12)]">
      {children}
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ffb347] to-accent text-sm font-black text-white">
      {name.slice(0, 1)}
    </div>
  );
}

export default function ContentPreview({
  content,
  brandName,
}: {
  content: ContentItem;
  brandName: string;
}) {
  const spec = CHANNEL_SPECS[content.channel];
  const meta = content.meta as Record<string, unknown>;
  const slides = Array.isArray(meta.slides) ? (meta.slides as { headline?: string; sub?: string }[]) : [];
  const handle = brandName.replace(/\s+/g, "").toLowerCase();

  let inner: React.ReactNode = null;

  if (content.channel === "instagram") {
    inner = (
      <PhoneFrame>
        <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-3">
          <Avatar name={brandName} />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-extrabold">{handle}</div>
            <div className="text-[10.5px] text-muted">광고 · 원본 오디오</div>
          </div>
        </div>
        <div className="relative aspect-[4/5] w-full bg-surface2">
          {content.images[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={content.images[0]} alt={content.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted">이미지 없음</div>
          )}
          {slides.length > 1 && (
            <div className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white">
              1/{slides.length}
            </div>
          )}
        </div>
        <div className="px-3.5 pb-4 pt-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3.5 text-ink">
              <Heart size={20} />
              <MessageCircle size={20} />
              <Send size={20} />
            </div>
            <Bookmark size={20} />
          </div>
          <div className="mt-2.5 text-[12px] font-bold">좋아요 1,240개</div>
          <div className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed">
            <span className="font-extrabold">{handle}</span>{" "}
            <span className="font-bold">{content.title}</span>
            {"\n"}
            {content.body}
          </div>
          <HashTags tags={content.hashtags} />
          <div className="mt-2 text-[10.5px] text-muted">방금 전</div>
        </div>
      </PhoneFrame>
    );
  } else if (content.channel === "threads") {
    inner = (
      <PhoneFrame>
        <div className="flex gap-3 px-4 py-4">
          <Avatar name={brandName} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-extrabold">{handle}</span>
              <span className="text-[11px] text-muted">· 방금</span>
            </div>
            <div className="mt-1.5 whitespace-pre-wrap text-[13.5px] leading-[1.65]">
              <span className="font-bold">{content.title}</span>
              {"\n\n"}
              {content.body}
            </div>
            {content.images[0] && (
              <div className="mt-3 overflow-hidden rounded-xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={content.images[0]} alt={content.title} className="aspect-[4/5] w-full object-cover" />
              </div>
            )}
            <div className="mt-3 flex items-center gap-5 text-muted">
              <span className="flex items-center gap-1 text-[11px]"><Heart size={15} /> 48</span>
              <span className="flex items-center gap-1 text-[11px]"><MessageCircle size={15} /> 12</span>
              <span className="flex items-center gap-1 text-[11px]"><Repeat2 size={15} /> 9</span>
              <span className="flex items-center gap-1 text-[11px]"><Send size={15} /></span>
            </div>
          </div>
        </div>
      </PhoneFrame>
    );
  } else if (content.channel === "youtube") {
    const variants = Array.isArray(meta.titleVariants) ? (meta.titleVariants as string[]) : [];
    const chapters = Array.isArray(meta.chapters) ? (meta.chapters as { time: string; title: string }[]) : [];
    inner = (
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-line bg-black">
          {content.images[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={content.images[0]} alt={content.title} className="aspect-video w-full object-cover" />
          ) : (
            <div className="flex aspect-video items-center justify-center text-xs text-white/60">썸네일 없음</div>
          )}
        </div>
        <div>
          <div className="text-[15px] font-extrabold leading-snug">{content.title}</div>
          <div className="mt-1.5 text-[12px] text-muted">{brandName} · 조회수 1.2천회 · 1시간 전</div>
        </div>
        <div className="rounded-xl bg-surface2/70 p-3.5">
          <div className="mb-1.5 text-[11px] font-extrabold text-muted">제목 3안 (A/B 테스트용)</div>
          <ol className="space-y-1 text-[12.5px] leading-relaxed">
            {variants.map((v, i) => (
              <li key={i}>{i + 1}. {v}</li>
            ))}
          </ol>
        </div>
        {chapters.length > 0 && (
          <div className="rounded-xl border border-line p-3.5">
            <div className="mb-1.5 text-[11px] font-extrabold text-muted">타임라인</div>
            <div className="space-y-1 text-[12px]">
              {chapters.map((ch) => (
                <div key={ch.time} className="flex gap-2.5">
                  <span className="w-10 shrink-0 font-mono text-muted">{ch.time}</span>
                  <span>{ch.title}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {typeof meta.description === "string" && (
          <div className="rounded-xl bg-surface2/70 p-3.5">
            <div className="mb-1.5 text-[11px] font-extrabold text-muted">설명란</div>
            <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed">{meta.description}</div>
          </div>
        )}
      </div>
    );
  } else if (content.channel === "google-seo") {
    const seo = (meta.seo ?? {}) as { metaTitle?: string; metaDescription?: string; slug?: string };
    inner = (
      <div className="space-y-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="mb-2 text-[11px] font-extrabold tracking-wide text-muted">구글 검색 결과 미리보기</div>
          <div className="text-[12px] text-[#202124]">https://{handle}.com › guide › {seo.slug || "post"}</div>
          <div className="mt-0.5 text-[18px] leading-snug text-[#1a0dab]">{seo.metaTitle || content.title}</div>
          <div className="mt-1 text-[13px] leading-relaxed text-[#4d5156]">{seo.metaDescription}</div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5">
          <h1 className="text-[22px] font-extrabold leading-snug">{content.body.split("\n")[0]?.replace(/^#\s*/, "") || content.title}</h1>
          <div className="prose-body mt-4">{content.body}</div>
          <HashTags tags={content.hashtags} />
        </div>
      </div>
    );
  } else {
    // naver-blog / naver-cafe
    inner = (
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#03c75a] text-xs font-black text-white">N</span>
            <span className="text-[12.5px] font-extrabold">{brandName}</span>
          </div>
          <ChannelBadge channel={content.channel} short />
        </div>
        <div className="px-5 py-5 md:px-7">
          <div className="text-[12px] font-bold text-muted">{spec.goal}</div>
          <h1 className="mt-1 text-[22px] font-extrabold leading-snug tracking-tight md:text-[24px]">{content.title}</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            {content.images.slice(0, 4).map((img, i) => (
              <div key={img + i} className="h-20 w-20 overflow-hidden rounded-lg border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img} alt={`${content.title} ${i + 1}`} className="h-full w-full object-cover" />
              </div>
            ))}
          </div>
          <div className="prose-body mt-5">{content.body}</div>
          <HashTags tags={content.hashtags} />
        </div>
      </div>
    );
  }

  return (
    <div className="card p-4 md:p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="section-title">채널 미리보기</div>
        <span className="text-[11px] font-semibold text-muted">{channelName(content.channel)} 규격 기준</span>
      </div>
      {inner}
      {content.images.length > 1 && content.channel !== "naver-blog" && content.channel !== "naver-cafe" && (
        <div className="mt-4">
          <div className="mb-2 text-[11px] font-extrabold text-muted">생성된 이미지 {content.images.length}장</div>
          <div className="flex flex-wrap gap-2">
            {content.images.map((img, i) => (
              <a key={img + i} href={img} target="_blank" rel="noreferrer" className="h-16 w-16 overflow-hidden rounded-lg border border-line">
                <Thumb src={img} alt={`이미지 ${i + 1}`} className="h-full w-full" />
              </a>
            ))}
          </div>
        </div>
      )}
      {content.channel !== "youtube" && content.channel !== "google-seo" && content.images.length > 0 && (
        <div className="mt-4 hidden">
          {/* keep channel preview self-contained */}
        </div>
      )}
    </div>
  );
}
