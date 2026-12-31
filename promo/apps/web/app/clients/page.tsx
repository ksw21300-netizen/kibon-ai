import Link from "next/link";
import { Building2, MapPin, Target, Volume2 } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { listAssets, listCampaigns, listContents, listPublications } from "@/lib/store";
import { PageHeader, StatCard } from "@/components/ui";
import { NewClientForm, SwitchClientButton } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const { client: current, clients } = await getCurrentClient();
  const summaries = clients.map((c) => {
    const contents = listContents({ clientId: c.id });
    const assets = listAssets(c.id);
    const campaigns = listCampaigns(c.id);
    const published = listPublications({ clientId: c.id }).filter((p) => p.status === "published").length;
    return { client: c, assets: assets.length, campaigns: campaigns.length, contents: contents.length, published };
  });
  const totalContents = summaries.reduce((s, x) => s + x.contents, 0);

  return (
    <div>
      <PageHeader
        eyebrow="AGENCY OS"
        title="고객사 관리"
        desc="홍보대행사처럼 여러 고객사(브랜드)를 한 워크스페이스에서 운영합니다. 고객사별로 상품·캠페인·콘텐츠·계정·성과가 완전히 분리됩니다."
        actions={<NewClientForm />}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard label="운영 중인 고객사" value={`${clients.length}곳`} sub={`현재 선택: ${current.name}`} accent />
        <StatCard label="전체 콘텐츠" value={`${totalContents}개`} sub="고객사별 콘텐츠 스튜디오에서 관리" />
        <StatCard label="화이트라벨 준비" value="Phase 4" sub="고객 승인 포털·리포트·과금은 다음 단계" />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {summaries.map(({ client, assets, campaigns, contents, published }) => {
          const isCurrent = client.id === current.id;
          return (
            <div
              key={client.id}
              className={`card p-5 ${isCurrent ? "border-accent/60 ring-1 ring-accent/20" : ""}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink text-base font-black text-white">
                    {client.name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[17px] font-extrabold tracking-tight">{client.name}</span>
                      {isCurrent && (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-extrabold text-accent">현재 선택</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                      {client.industry && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 size={12} /> {client.industry}
                        </span>
                      )}
                      {client.region && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} /> {client.region}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {!isCurrent && <SwitchClientButton clientId={client.id} />}
              </div>

              {client.description && <p className="mt-3 text-[12.5px] leading-relaxed text-[#4b463f]">{client.description}</p>}

              <div className="mt-3 space-y-1.5 rounded-xl bg-surface2/60 p-3 text-[12px] leading-relaxed">
                <div className="flex gap-2">
                  <Target size={13} className="mt-0.5 shrink-0 text-muted" />
                  <span>
                    <b className="text-ink">타깃</b> {client.targetAudience || "미설정"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Volume2 size={13} className="mt-0.5 shrink-0 text-muted" />
                  <span>
                    <b className="text-ink">브랜드 톤</b> {client.brandTone || "미설정"}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[
                  ["상품", assets],
                  ["캠페인", campaigns],
                  ["콘텐츠", contents],
                  ["발행", published],
                ].map(([label, n]) => (
                  <div key={label} className="rounded-xl border border-line py-2">
                    <div className="text-[16px] font-extrabold">{n}</div>
                    <div className="text-[10.5px] font-semibold text-muted">{label}</div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/assets" className="btn btn-outline btn-sm">
                  상품 보기
                </Link>
                <Link href="/campaigns" className="btn btn-outline btn-sm">
                  캠페인 보기
                </Link>
                <Link href="/analytics" className="btn btn-ghost btn-sm">
                  성과 분석
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
