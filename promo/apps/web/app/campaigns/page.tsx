import Link from "next/link";
import { ArrowRight, Megaphone } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAsset, listAssets, listCampaigns, listContents, listPlans } from "@/lib/store";
import { campaignGoalLabel } from "@/lib/planner";
import { CHANNEL_SPECS } from "@/lib/channels";
import { PageHeader, StatusBadge } from "@/components/ui";
import { NewCampaignForm } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const { client } = await getCurrentClient();
  const campaigns = listCampaigns(client.id);
  const assets = listAssets(client.id);
  const contents = listContents({ clientId: client.id });

  return (
    <div>
      <PageHeader
        eyebrow="CAMPAIGNS"
        title="캠페인"
        desc="상품·목표·채널·하루 생산량을 정하면 키워드 클러스터와 5일 플랜을 자동 설계합니다. 자동 운영이 켜져 있으면 플랜을 스스로 소화하고 다음 주제로 계속 확장합니다."
      />

      <div className="mb-5">
        <NewCampaignForm assets={assets.map((a) => ({ id: a.id, name: a.name }))} />
      </div>

      {campaigns.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
          <Megaphone size={28} className="text-muted" />
          <div className="mt-3 text-[15px] font-extrabold">아직 캠페인이 없습니다</div>
          <div className="mt-1 text-[12.5px] text-muted">상품을 등록한 뒤 위에서 첫 캠페인을 만들어 보세요.</div>
          <Link href="/assets" className="btn btn-primary btn-sm mt-4">
            상품 등록하러 가기
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((c) => {
            const asset = getAsset(c.assetId);
            const plans = listPlans(c.id);
            const cContents = contents.filter((x) => x.campaignId === c.id);
            const published = cContents.filter((x) => x.status === "published").length;
            const done = plans.filter((p) => p.status !== "planned").length;
            const pct = Math.round((done / Math.max(1, plans.length)) * 100);
            return (
              <div key={c.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={c.status} />
                      <span className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-bold text-muted">
                        {campaignGoalLabel(c.objective)}
                      </span>
                    </div>
                    <Link href={`/campaigns/${c.id}`} className="mt-2 block text-[18px] font-extrabold leading-snug tracking-tight hover:text-accent">
                      {c.title}
                    </Link>
                    <div className="mt-1 text-[12px] text-muted">
                      {asset?.name ?? "상품"} · 시작 {c.startDate} · 하루 목표 {c.dailyTarget}개
                    </div>
                  </div>
                  <Link href={`/campaigns/${c.id}`} className="btn btn-outline btn-sm shrink-0">
                    상세 <ArrowRight size={13} />
                  </Link>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.channels.map((ch) => (
                    <span
                      key={ch}
                      className="rounded-full px-2 py-0.5 text-[10.5px] font-extrabold"
                      style={{ background: CHANNEL_SPECS[ch].soft, color: CHANNEL_SPECS[ch].color }}
                    >
                      {CHANNEL_SPECS[ch].name}
                    </span>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                  {[
                    ["플랜", `${done}/${plans.length}`],
                    ["콘텐츠", String(cContents.length)],
                    ["발행", String(published)],
                    ["키워드", String(c.keywords.length)],
                  ].map(([label, n]) => (
                    <div key={label} className="rounded-xl border border-line py-2">
                      <div className="text-[15px] font-extrabold">{n}</div>
                      <div className="text-[10.5px] font-semibold text-muted">{label}</div>
                    </div>
                  ))}
                </div>

                <div className="mt-3">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface2">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 text-right text-[10.5px] font-bold text-muted">플랜 진행률 {pct}%</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
