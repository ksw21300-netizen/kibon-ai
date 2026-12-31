import Link from "next/link";
import { ArrowRight, PackageOpen, PencilLine, Sparkles } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { listAssets, listCampaigns, listContents } from "@/lib/store";
import { PageHeader, Thumb } from "@/components/ui";
import { CreateCampaignButton, NewAssetForm } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

export default async function AssetsPage() {
  const { client } = await getCurrentClient();
  const assets = listAssets(client.id);
  const campaigns = listCampaigns(client.id);
  const contents = listContents({ clientId: client.id });

  return (
    <div>
      <PageHeader
        eyebrow="CONTENT DNA"
        title="상품 · 자산"
        desc="상품의 사실·USP·금지어·후기 포인트·이미지를 ‘Content DNA’로 저장하면, 모든 채널 콘텐츠가 이 사실만 근거로 생성되고 AI 검수가 팩트를 검증합니다."
      />

      <div className="mb-5">
        <NewAssetForm />
      </div>

      {assets.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
          <PackageOpen size={28} className="text-muted" />
          <div className="mt-3 text-[15px] font-extrabold">등록된 상품이 없습니다</div>
          <div className="mt-1 text-[12.5px] text-muted">첫 상품을 등록하고 Content DNA를 채우면 6개 채널 콘텐츠를 만들 수 있습니다.</div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {assets.map((a) => {
            const assetCampaigns = campaigns.filter((c) => c.assetId === a.id);
            const assetContents = contents.filter((c) => c.assetId === a.id);
            const dna = [
              a.usps.length > 0,
              a.facts.length > 0,
              a.keywords.length > 0,
              a.proof.length > 0,
              a.forbidden.length > 0,
              a.images.length > 0,
            ].filter(Boolean).length;
            return (
              <div key={a.id} className="card flex flex-col overflow-hidden">
                <Link href={`/assets/${a.id}`} className="relative block aspect-[16/10] w-full overflow-hidden bg-surface2">
                  <Thumb src={a.images[0]} alt={a.name} className="h-full w-full" />
                  <span className="absolute left-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[10.5px] font-extrabold text-white">
                    DNA {dna}/6
                  </span>
                </Link>
                <div className="flex flex-1 flex-col p-4">
                  <div className="text-[10.5px] font-extrabold tracking-wider text-muted">{a.category || "상품"}</div>
                  <Link href={`/assets/${a.id}`} className="mt-0.5 text-[16px] font-extrabold leading-snug tracking-tight hover:text-accent">
                    {a.name}
                  </Link>
                  <div className="mt-1 text-[13px] font-bold text-accent">{a.price || "가격 미정"}</div>
                  <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-muted">{a.description || "상품 설명이 아직 없습니다."}</p>
                  <div className="mt-3 flex flex-wrap gap-1">
                    {a.keywords.slice(0, 4).map((k) => (
                      <span key={k} className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-semibold text-[#5b554c]">
                        {k}
                      </span>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center gap-3 text-[11.5px] font-semibold text-muted">
                    <span>캠페인 {assetCampaigns.length}</span>
                    <span>콘텐츠 {assetContents.length}</span>
                    <span>이미지 {a.images.length}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <CreateCampaignButton
                      assetId={a.id}
                      label={assetCampaigns.length ? "새 캠페인 시작" : "이 상품으로 캠페인 만들기"}
                      className="btn btn-primary btn-sm"
                    />
                    <Link href={`/assets/${a.id}`} className="btn btn-outline btn-sm">
                      <PencilLine size={13} /> DNA 편집
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-[#f5d6c8] bg-accent-soft/50 p-4 text-[12px] leading-relaxed text-[#5a463d]">
        <Sparkles size={14} className="mr-1 inline text-accent" />
        <b className="text-ink">Content DNA 팁:</b> 사실(facts)은 가격·용량·원재료·사용법처럼 숫자로 검증되는 문장만 넣으세요. AI 검수가 콘텐츠 속 숫자가 DNA에 없으면 경고를 띄웁니다. 금지어(최고·완치 등)는 자동 수정에서 안전한 표현으로 치환됩니다.
        <Link href="/assets" className="ml-1 font-bold text-accent">
          상품별 DNA 완성도 확인 <ArrowRight size={12} className="inline" />
        </Link>
      </div>
    </div>
  );
}
