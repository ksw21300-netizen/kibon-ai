import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Download, Lightbulb } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAsset, listContents, listPlans } from "@/lib/store";
import { getCampaign } from "@/lib/store";
import { campaignGoalLabel } from "@/lib/planner";
import { CHANNEL_SPECS, EXTRA_CHANNEL_IDEAS } from "@/lib/channels";
import type { KeywordIntent } from "@/lib/types";
import { kstDate, kstDateAdd } from "@/lib/utils";
import { ChannelBadge, PageHeader, ScoreBadge, StatCard, StatusBadge, Thumb } from "@/components/ui";
import {
  ApproveButton,
  CampaignStatusButton,
  GenerateCampaignButton,
  GeneratePlanButton,
  PublishAllButton,
} from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

const INTENT_LABEL: Record<KeywordIntent, string> = {
  informational: "정보형 (후기·활용법)",
  commercial: "상업형 (추천·가격)",
  local: "로컬형 (지역·특산품)",
  transactional: "전환형 (구매·할인)",
};

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = getCampaign(id);
  if (!campaign) notFound();
  const { client } = await getCurrentClient();
  const asset = getAsset(campaign.assetId);
  const plans = listPlans(campaign.id);
  const contents = listContents({ clientId: client.id, campaignId: campaign.id });
  const contentByPlan = new Map(contents.filter((c) => c.planId).map((c) => [c.planId as string, c]));

  const today = kstDate();
  const tomorrow = kstDateAdd(1, new Date(`${today}T12:00:00+09:00`));
  const planned = plans.filter((p) => p.status === "planned").length;
  const generated = plans.filter((p) => p.status !== "planned").length;
  const needsApproval = contents.filter((c) => c.status === "needs_approval").length;
  const approved = contents.filter((c) => c.status === "approved").length;
  const published = contents.filter((c) => c.status === "published").length;

  const days = [...new Set(plans.map((p) => p.day))].sort();
  const keywordGroups = (Object.keys(INTENT_LABEL) as KeywordIntent[]).map((intent) => ({
    intent,
    items: campaign.keywords.filter((k) => k.intent === intent),
  }));

  return (
    <div>
      <Link href="/campaigns" className="mb-3 inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-accent">
        <ArrowLeft size={13} /> 캠페인 전체
      </Link>
      <PageHeader
        eyebrow={`${campaignGoalLabel(campaign.objective)} · ${campaign.startDate} 시작`}
        title={campaign.title}
        desc={`${asset?.name ?? "상품"} · ${campaign.channels.length}개 채널 · 하루 목표 ${campaign.dailyTarget}개`}
        actions={
          <>
            <CampaignStatusButton campaignId={campaign.id} status={campaign.status} />
            <GenerateCampaignButton campaignId={campaign.id} plannedCount={planned} />
            <PublishAllButton campaignId={campaign.id} count={approved} />
            <a href={`/api/export?campaignId=${campaign.id}`} className="btn btn-outline btn-sm">
              <Download size={13} /> ZIP
            </a>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard label="플랜" value={`${generated}/${plans.length}`} sub={`예정 ${planned}개 남음`} accent={planned === 0} />
        <StatCard label="콘텐츠" value={`${contents.length}개`} sub="캠페인에서 생성된 전체" />
        <StatCard label="승인 대기" value={`${needsApproval}건`} sub="검수 후 승인 필요" />
        <StatCard label="승인 완료" value={`${approved}건`} sub="발행 대기 중" />
        <StatCard label="발행 완료" value={`${published}건`} sub="미리보기/실제 포함" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          {/* 플랜 캘린더 */}
          <div className="card p-5 md:p-6">
            <div className="mb-1 flex items-center justify-between">
              <div className="section-title flex items-center gap-2">
                <CalendarDays size={16} className="text-accent" /> 5일 발행 캘린더
              </div>
              <Link href={`/assets/${campaign.assetId}`} className="text-xs font-bold text-accent">
                상품 DNA 보기 →
              </Link>
            </div>
            <div className="mb-4 text-[12px] leading-relaxed text-muted">
              플랜은 채널별 최적 시간대·앵글·키워드가 배정된 초안표입니다. 각 항목을 생성하거나, 자동 운영이 켜져 있으면 45초마다 스스로 생성됩니다. 플랜이 모두 소진되면 새 주제로 자동 연장됩니다.
            </div>
            {days.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
                플랜이 없습니다. 상단의 ‘남은 플랜 생성’ 또는 자동 운영을 실행하세요.
              </div>
            ) : (
              <div className="space-y-5">
                {days.map((day) => {
                  const dayPlans = plans.filter((p) => p.day === day);
                  const label = day === today ? "오늘" : day === tomorrow ? "내일" : day.slice(5).replace("-", ".");
                  return (
                    <div key={day}>
                      <div className="mb-2 flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${day === today ? "bg-accent text-white" : "bg-surface2 text-[#4f4a42]"}`}>
                          {label}
                        </span>
                        <span className="text-[11.5px] font-bold text-muted">{day}</span>
                        <span className="text-[11px] text-muted">
                          {dayPlans.length}개 · 생성 {dayPlans.filter((p) => p.status !== "planned").length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {dayPlans.map((p) => {
                          const content = contentByPlan.get(p.id);
                          return (
                            <div key={p.id} className="flex flex-wrap items-center gap-2.5 rounded-xl border border-line px-3 py-2.5">
                              <ChannelBadge channel={p.channel} short />
                              <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-bold text-accent">{p.angle}</span>
                              <span className="min-w-0 flex-1 truncate text-[12px] text-[#3f3a33]">“{p.keyword}”</span>
                              {content ? (
                                <div className="flex items-center gap-1.5">
                                  <StatusBadge status={content.status} />
                                  <ScoreBadge score={content.score} />
                                  <Link href={`/studio/${content.id}`} className="btn btn-ghost btn-sm">
                                    열기
                                  </Link>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-semibold text-muted">예정</span>
                                  <GeneratePlanButton planId={p.id} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 콘텐츠 목록 */}
          <div className="card p-5 md:p-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="section-title">캠페인 콘텐츠 ({contents.length})</div>
              <Link href={`/studio?campaignId=${campaign.id}`} className="text-xs font-bold text-accent">
                스튜디오에서 보기 →
              </Link>
            </div>
            {contents.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">아직 생성된 콘텐츠가 없습니다.</div>
            ) : (
              <div className="divide-y divide-line">
                {contents.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <Link href={`/studio/${c.id}`} className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-line">
                      <Thumb src={c.images[0]} alt={c.title} className="h-full w-full" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ChannelBadge channel={c.channel} short />
                        <StatusBadge status={c.status} />
                        <ScoreBadge score={c.score} />
                      </div>
                      <Link href={`/studio/${c.id}`} className="mt-1 block truncate text-[13.5px] font-bold hover:text-accent">
                        {c.title}
                      </Link>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {c.meta.angle as string} · “{c.meta.keyword as string}” · {c.aiModel}
                      </div>
                    </div>
                    {c.status === "needs_approval" && <ApproveButton contentId={c.id} status={c.status} />}
                    <Link href={`/studio/${c.id}`} className="btn btn-ghost btn-sm">
                      열기
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 사이드 */}
        <div className="space-y-5">
          <div className="card p-5">
            <div className="section-title">키워드 클러스터 ({campaign.keywords.length})</div>
            <div className="mt-1 text-[11px] text-muted">검색 의도별로 묶인 키워드 풀. 콘텐츠마다 최적의 키워드가 자동 배정됩니다.</div>
            <div className="mt-3 space-y-3">
              {keywordGroups.map(({ intent, items }) =>
                items.length ? (
                  <div key={intent}>
                    <div className="text-[11.5px] font-extrabold text-[#4f4a42]">{INTENT_LABEL[intent]}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {items.map((k) => (
                        <span key={k.keyword} className="rounded-full bg-surface2 px-2 py-0.5 text-[11px] font-semibold text-[#4f4a42]">
                          {k.keyword}
                          <span className="ml-1 text-[10px] font-normal text-muted">월 {k.volume}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title">채널별 구성</div>
            <div className="mt-3 space-y-2">
              {campaign.channels.map((ch) => {
                const chPlans = plans.filter((p) => p.channel === ch);
                const chContents = contents.filter((c) => c.channel === ch);
                const spec = CHANNEL_SPECS[ch];
                return (
                  <div key={ch} className="rounded-xl border border-line px-3 py-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] font-extrabold">{spec.name}</span>
                      <span className="text-[11px] font-semibold text-muted">
                        플랜 {chPlans.length} · 생성 {chContents.length}
                      </span>
                    </div>
                    <div className="mt-1 text-[10.5px] leading-relaxed text-muted">{spec.goal}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title flex items-center gap-1.5">
              <Lightbulb size={14} className="text-accent" /> 다음에 추가할 채널
            </div>
            <div className="mt-1 text-[11px] text-muted">효과가 검증된 확장 채널입니다. Phase 2에서 자동화가 붙습니다.</div>
            <div className="mt-3 space-y-2.5">
              {EXTRA_CHANNEL_IDEAS.map((x) => (
                <div key={x.name}>
                  <div className="text-[12px] font-extrabold">{x.name}</div>
                  <div className="text-[11px] leading-relaxed text-muted">{x.why}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
