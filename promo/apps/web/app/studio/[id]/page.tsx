import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, ExternalLink, XCircle } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAsset, getCampaign, getContent, listPublications } from "@/lib/store";
import { formatLabel, kstTime } from "@/lib/utils";
import type { ReviewFinding } from "@/lib/types";
import { ChannelBadge, PageHeader, ScoreBadge, StatusBadge } from "@/components/ui";
import ContentEditor from "@/components/ContentEditor";
import ContentPreview from "@/components/ContentPreview";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<ReviewFinding["type"], string> = {
  fact: "팩트 체크",
  compliance: "컴플라이언스",
  channel: "채널 규격",
  quality: "품질",
};

export default async function StudioDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const content = getContent(id);
  if (!content) notFound();
  const { client } = await getCurrentClient();
  const asset = getAsset(content.assetId);
  const campaign = getCampaign(content.campaignId);
  const publications = listPublications({ contentId: content.id });
  const published = publications.find((p) => p.status === "published");

  const groups = (Object.keys(CATEGORY_LABEL) as ReviewFinding["type"][]).map((type) => ({
    type,
    items: content.review.filter((r) => r.type === type),
  }));
  const failCount = content.review.filter((r) => r.result === "fail").length;
  const warnCount = content.review.filter((r) => r.result === "warn").length;

  return (
    <div>
      <Link href="/studio" className="mb-3 inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-accent">
        <ArrowLeft size={13} /> 콘텐츠 스튜디오
      </Link>
      <PageHeader
        eyebrow={`${content.channel === "google-seo" ? "GOOGLE SEO" : content.channel === "naver-blog" ? "NAVER BLOG" : content.channel === "naver-cafe" ? "NAVER CAFE" : content.channel === "instagram" ? "INSTAGRAM" : content.channel === "threads" ? "THREADS" : "YOUTUBE"} · ${formatLabel(content.format)}`}
        title={content.title}
        desc={`${campaign?.title ?? "캠페인"} · 키워드 “${content.meta.keyword as string}” · ${content.meta.angle as string} · 변형 ${content.variant} · ${content.aiModel}`}
        actions={
          <>
            <ChannelBadge channel={content.channel} />
            <StatusBadge status={content.status} />
            <ScoreBadge score={content.score} />
            {published && (
              <Link href={`/p/${content.id}`} className="btn btn-outline btn-sm">
                <ExternalLink size={13} /> 발행 미리보기
              </Link>
            )}
            <a href={`/api/export?contentId=${content.id}`} className="btn btn-ghost btn-sm">
              <Download size={13} /> ZIP
            </a>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="space-y-5">
          <ContentEditor content={content} />

          <div className="card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="section-title">AI 검수 리포트</div>
              <div className="flex items-center gap-2 text-[11.5px] font-bold">
                <span className="text-danger">실패 {failCount}</span>
                <span className="text-warn">경고 {warnCount}</span>
                <span className="text-muted">총 {content.review.length}개 항목</span>
              </div>
            </div>
            <div className="space-y-3">
              {groups.map(({ type, items }) =>
                items.length ? (
                  <div key={type}>
                    <div className="text-[11.5px] font-extrabold text-muted">{CATEGORY_LABEL[type]}</div>
                    <div className="mt-1.5 space-y-1.5">
                      {items.map((f, i) => (
                        <div key={i} className="flex items-start gap-2 rounded-lg border border-line px-2.5 py-2 text-[12px] leading-relaxed">
                          {f.result === "pass" ? (
                            <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" />
                          ) : f.result === "warn" ? (
                            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />
                          ) : (
                            <XCircle size={14} className="mt-0.5 shrink-0 text-danger" />
                          )}
                          <span className={f.result === "pass" ? "text-muted" : "text-ink"}>{f.message}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title">콘텐츠 정보</div>
            <div className="mt-3 grid gap-2 text-[12px] sm:grid-cols-2">
              <div>
                <span className="text-muted">상품</span>
                <div className="font-bold">
                  {asset ? (
                    <Link href={`/assets/${asset.id}`} className="hover:text-accent">
                      {asset.name}
                    </Link>
                  ) : (
                    "-"
                  )}
                </div>
              </div>
              <div>
                <span className="text-muted">캠페인</span>
                <div className="font-bold">
                  {campaign ? (
                    <Link href={`/campaigns/${campaign.id}`} className="hover:text-accent">
                      {campaign.title}
                    </Link>
                  ) : (
                    "-"
                  )}
                </div>
              </div>
              <div>
                <span className="text-muted">생성 시각</span>
                <div className="font-bold">{kstTime(content.createdAt)}</div>
              </div>
              <div>
                <span className="text-muted">발행 시각</span>
                <div className="font-bold">{content.publishedAt ? kstTime(content.publishedAt) : "미발행"}</div>
              </div>
              <div>
                <span className="text-muted">발행 채널/방식</span>
                <div className="font-bold">
                  {published ? `${published.mode === "preview" ? "미리보기" : published.mode === "api" ? "공식 API" : published.mode === "browser" ? "브라우저 자동화" : "수동"} · ${published.externalUrl ?? "-"}` : "-"}
                </div>
              </div>
              <div>
                <span className="text-muted">해시태그</span>
                <div className="font-bold">{content.hashtags.length}개 · 이미지 {content.images.length}장</div>
              </div>
            </div>
            {published && (
              <div className="mt-3 rounded-lg bg-surface2/70 px-3 py-2 text-[11.5px] leading-relaxed text-muted">
                발행 URL:{" "}
                <Link href={published.externalUrl || `/p/${content.id}`} className="font-bold text-accent">
                  {published.externalUrl || `/p/${content.id}`}
                </Link>
                <span className="ml-2">· 외부 채널 게시는 계정 연결 후 실제 발행 모드에서 이뤄집니다.</span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-5 lg:sticky lg:top-6 lg:self-start">
          <ContentPreview content={content} brandName={client.name} />
          {content.images.length > 0 && (
            <div className="card p-5">
              <div className="section-title mb-3">생성된 이미지 ({content.images.length})</div>
              <div className="grid grid-cols-2 gap-2">
                {content.images.map((img, i) => (
                  <a key={img + i} href={img} target="_blank" rel="noreferrer" className="block aspect-[4/3] overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img} alt={`${content.title} 이미지 ${i + 1}`} className="h-full w-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
