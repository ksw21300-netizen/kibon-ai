import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, Sparkles } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAsset, listCampaigns, listContents } from "@/lib/store";
import { clusterKeywords } from "@/lib/planner";
import { PRIMARY_CHANNELS, CHANNEL_SPECS } from "@/lib/channels";
import type { KeywordIntent } from "@/lib/types";
import { ChannelBadge, PageHeader, Thumb } from "@/components/ui";
import { AssetEditor, CreateCampaignButton } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

const INTENT_META: Record<KeywordIntent, { label: string; desc: string }> = {
  informational: { label: "정보형", desc: "후기·효능·활용법 — 블로그·유튜브·SEO" },
  commercial: { label: "상업형", desc: "추천·가격·비교 — 블로그·인스타·스레드" },
  local: { label: "로컬형", desc: "지역·특산품 키워드 — 카페·플레이스" },
  transactional: { label: "전환형", desc: "구매·할인·배송 — 스토어·광고" },
};

export default async function AssetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asset = getAsset(id);
  if (!asset) notFound();
  const { client } = await getCurrentClient();
  const campaigns = listCampaigns(client.id).filter((c) => c.assetId === asset.id);
  const contents = listContents({ clientId: client.id }).filter((c) => c.assetId === asset.id);
  const keywords = clusterKeywords(asset, client.region);

  const dnaChecks: { label: string; ok: boolean; hint: string }[] = [
    { label: "USP (차별점)", ok: asset.usps.length > 0, hint: `${asset.usps.length}개` },
    { label: "검증 가능한 사실", ok: asset.facts.length > 0, hint: `${asset.facts.length}개` },
    { label: "핵심 키워드", ok: asset.keywords.length > 0, hint: `${asset.keywords.length}개` },
    { label: "후기·사회적 증거", ok: asset.proof.length > 0, hint: `${asset.proof.length}개` },
    { label: "금지어", ok: asset.forbidden.length > 0, hint: `${asset.forbidden.length}개` },
    { label: "상품 이미지", ok: asset.images.length > 0, hint: `${asset.images.length}장` },
  ];
  const dnaScore = Math.round((dnaChecks.filter((c) => c.ok).length / dnaChecks.length) * 100);

  return (
    <div>
      <Link href="/assets" className="mb-3 inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-accent">
        <ArrowLeft size={13} /> 상품·자산 전체
      </Link>
      <PageHeader
        eyebrow={asset.category || "PRODUCT"}
        title={asset.name}
        desc={`${asset.price || "가격 미정"} · Content DNA 완성도 ${dnaScore}% · 이 상품으로 만든 콘텐츠 ${contents.length}개`}
        actions={
          <>
            <CreateCampaignButton assetId={asset.id} label={campaigns.length ? "새 캠페인 시작" : "이 상품으로 캠페인 만들기"} />
            {campaigns[0] && (
              <Link href={`/campaigns/${campaigns[0].id}`} className="btn btn-outline">
                캠페인 보기
              </Link>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {asset.images.length > 0 ? (
          asset.images.slice(0, 4).map((img, i) => (
            <a
              key={img + i}
              href={img}
              target="_blank"
              rel="noreferrer"
              className="block aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-surface2"
            >
              <Thumb src={img} alt={`${asset.name} 이미지 ${i + 1}`} className="h-full w-full" />
            </a>
          ))
        ) : (
          <div className="col-span-full rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
            상품 이미지가 없습니다. 아래 편집기에서 업로드하거나 샘플 이미지를 추가하세요.
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <AssetEditor asset={asset} />

        <div className="space-y-5">
          <div className="card p-5">
            <div className="section-title">DNA 완성도</div>
            <div className="mt-3 flex items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface2">
                <div className="h-full rounded-full bg-accent" style={{ width: `${dnaScore}%` }} />
              </div>
              <span className="text-[13px] font-extrabold">{dnaScore}%</span>
            </div>
            <div className="mt-3 space-y-2">
              {dnaChecks.map((c) => (
                <div key={c.label} className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5">
                    {c.ok ? <CheckCircle2 size={14} className="text-ok" /> : <Circle size={14} className="text-muted" />}
                    <span className={c.ok ? "font-bold" : "text-muted"}>{c.label}</span>
                  </span>
                  <span className="text-[11px] text-muted">{c.hint}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title">예상 키워드 클러스터</div>
            <div className="mt-1 text-[11px] text-muted">상품 DNA와 지역({client.region || "전국"})을 조합해 생성한 검색 의도별 키워드입니다.</div>
            <div className="mt-3 space-y-3">
              {(Object.keys(INTENT_META) as KeywordIntent[]).map((intent) => {
                const list = keywords.filter((k) => k.intent === intent);
                if (!list.length) return null;
                return (
                  <div key={intent}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-[12px] font-extrabold">{INTENT_META[intent].label}</span>
                      <span className="text-[10.5px] text-muted">{INTENT_META[intent].desc}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {list.slice(0, 8).map((k) => (
                        <span key={k.keyword} className="rounded-full bg-surface2 px-2 py-0.5 text-[11px] font-semibold text-[#4f4a42]">
                          {k.keyword}
                          <span className="ml-1 text-[10px] font-normal text-muted">{k.volume}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title flex items-center gap-1.5">
              <Sparkles size={14} className="text-accent" /> 이 상품으로 만들 수 있는 콘텐츠
            </div>
            <div className="mt-3 space-y-2">
              {PRIMARY_CHANNELS.map((ch) => (
                <div key={ch} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-2">
                  <ChannelBadge channel={ch} />
                  <span className="text-right text-[10.5px] leading-tight text-muted">{CHANNEL_SPECS[ch].goal}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
