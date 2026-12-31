import Link from "next/link";
import { ArrowRight, ChevronRight, Megaphone, Sparkles, Zap } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import {
  getAsset,
  listAccounts,
  listActivity,
  listCampaigns,
  listContents,
  listPlans,
  listPublications,
} from "@/lib/store";
import { getAnalytics } from "@/lib/insights";
import { schedulerInfo } from "@/lib/scheduler";
import { aiStatus } from "@/lib/ai";
import { CHANNEL_SPECS, PRIMARY_CHANNELS, channelName } from "@/lib/channels";
import { campaignGoalLabel } from "@/lib/planner";
import { STATUS_META, formatNumber, kstDate, kstRange, kstTime } from "@/lib/utils";
import {
  ChannelBadge,
  PageHeader,
  ScoreBadge,
  StatCard,
  StatusBadge,
  Thumb,
} from "@/components/ui";
import { ApproveButton, GenerateCampaignButton, RunAutoButton } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { client } = await getCurrentClient();
  const contents = listContents({ clientId: client.id });
  const campaigns = listCampaigns(client.id);
  const campaign = campaigns.find((c) => c.status === "active") ?? campaigns[0] ?? null;
  const asset = campaign ? getAsset(campaign.assetId) : null;
  const plans = campaign ? listPlans(campaign.id) : [];
  const campaignContents = campaign ? contents.filter((c) => c.campaignId === campaign.id) : [];
  const publications = listPublications({ clientId: client.id });
  const accounts = listAccounts(client.id);
  const activity = listActivity(client.id, 6);
  const analytics = getAnalytics(client.id);
  const sched = schedulerInfo();
  const ai = aiStatus();

  const today = kstDate();
  const { start, end } = kstRange(today);
  const todayCount = contents.filter((c) => c.createdAt >= start && c.createdAt < end).length;
  const pending = contents.filter((c) => c.status === "needs_approval").length;
  const approved = contents.filter((c) => c.status === "approved").length;
  const publishedCount = publications.filter((p) => p.status === "published").length;

  const planByChannel = new Map<string, { planned: number; generated: number; published: number }>();
  for (const p of plans) {
    const cur = planByChannel.get(p.channel) ?? { planned: 0, generated: 0, published: 0 };
    if (p.status === "planned") cur.planned++;
    else cur.generated++;
    planByChannel.set(p.channel, cur);
  }
  for (const c of campaignContents) {
    if (c.status === "published") {
      const cur = planByChannel.get(c.channel) ?? { planned: 0, generated: 0, published: 0 };
      cur.published++;
      planByChannel.set(c.channel, cur);
    }
  }
  const totalPlan = Math.max(plans.length, 1);
  const donePlan = plans.filter((p) => p.status !== "planned").length;
  const progress = Math.round((donePlan / totalPlan) * 100);

  const actions: { label: string; href: string; hint: string }[] = [];
  if (pending > 0) actions.push({ label: `승인 대기 ${pending}건 검수·승인`, href: "/studio?status=needs_approval", hint: "AI 검수 결과를 확인하고 승인하세요" });
  if (approved > 0) actions.push({ label: `승인된 콘텐츠 ${approved}건 발행`, href: "/publish", hint: "배포 센터에서 한 번에 발행" });
  if (!ai.configured) actions.push({ label: "AI 모델 연결하기", href: "/settings", hint: "Claude·Gemini·Solar·로컬 모델로 품질 업그레이드" });
  if (todayCount === 0) actions.push({ label: "오늘 첫 콘텐츠 생성하기", href: "/studio", hint: "빠른 생성으로 1분 만에 시작" });
  actions.push({ label: "승리 패턴 확인하기", href: "/analytics", hint: "성과 데이터에서 다음 캠페인 힌트 얻기" });

  return (
    <div>
      <PageHeader
        eyebrow="DASHBOARD"
        title={`${client.name} 홍보 현황`}
        desc={`${today} (KST) · ${campaign ? campaignGoalLabel(campaign.objective) : "캠페인 없음"} · 자동 운영 ${sched.enabled ? "켜짐" : "꺼짐"}`}
        actions={
          <>
            <Link href="/studio" className="btn btn-primary">
              <Sparkles size={15} /> 콘텐츠 생성
            </Link>
            <RunAutoButton className="btn btn-outline" />
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="오늘 생성" value={`${todayCount}개`} sub={`하루 목표 ${campaign?.dailyTarget ?? 3}개 · 자동 운영 ${sched.enabled ? "작동 중" : "대기"}`} accent={todayCount > 0} />
        <StatCard label="승인 대기" value={`${pending}건`} sub={approved > 0 ? `승인 완료 ${approved}건은 발행 대기 중` : "AI 검수 통과분을 확인하세요"} />
        <StatCard label="발행 완료" value={`${publishedCount}건`} sub={`전체 콘텐츠 ${contents.length}개 · 실패 ${publications.filter((p) => p.status === "failed").length}건`} />
        <StatCard label="총 조회수 (최신 스냅샷)" value={formatNumber(analytics.totals.views)} sub={`참여율 ${analytics.totals.engagementRate}% · 전환 ${formatNumber(analytics.totals.conversions)}`} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* 캠페인 */}
          {campaign ? (
            <div className="card p-5 md:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Megaphone size={16} className="text-accent" />
                    <span className="text-[11px] font-extrabold tracking-wider text-muted">진행 중인 캠페인</span>
                    <StatusBadge status={campaign.status} />
                  </div>
                  <div className="mt-1.5 text-[20px] font-extrabold tracking-tight">{campaign.title}</div>
                  <div className="mt-1 text-[12.5px] text-muted">
                    {asset?.name ?? "상품"} · {campaignGoalLabel(campaign.objective)} · 키워드 {campaign.keywords.length}개
                  </div>
                </div>
                <Link href={`/campaigns/${campaign.id}`} className="btn btn-outline btn-sm">
                  캠페인 보기 <ChevronRight size={13} />
                </Link>
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-[11.5px] font-bold text-muted">
                  <span>발행 플랜 진행률</span>
                  <span>{donePlan}/{plans.length} 플랜 생성됨 · {progress}%</span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface2">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress}%` }} />
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {campaign.channels.map((ch) => {
                  const s = planByChannel.get(ch) ?? { planned: 0, generated: 0, published: 0 };
                  const spec = CHANNEL_SPECS[ch];
                  return (
                    <div key={ch} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5">
                      <span className="h-8 w-1 rounded-full" style={{ background: spec.color }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[12.5px] font-extrabold">{spec.name}</span>
                          <span className="text-[11px] font-semibold text-muted">
                            예정 {s.planned} · 발행 {s.published}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface2">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Math.round((s.generated / Math.max(1, s.planned + s.generated)) * 100))}%`,
                              background: spec.color,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <GenerateCampaignButton campaignId={campaign.id} plannedCount={plans.filter((p) => p.status === "planned").length} />
                <Link href={`/campaigns/${campaign.id}`} className="btn btn-ghost btn-sm">
                  키워드·캘린더 보기
                </Link>
                <a href={`/api/export?campaignId=${campaign.id}`} className="btn btn-ghost btn-sm">
                  ZIP 내보내기
                </a>
              </div>
            </div>
          ) : (
            <div className="card p-6 text-sm text-muted">
              아직 캠페인이 없습니다. <Link href="/assets" className="font-bold text-accent">상품을 등록하고 첫 캠페인을 만드세요 →</Link>
            </div>
          )}

          {/* 최근 콘텐츠 */}
          <div className="card p-5 md:p-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="section-title">최근 콘텐츠</div>
              <Link href="/studio" className="text-xs font-bold text-accent">
                스튜디오 전체 보기 →
              </Link>
            </div>
            {contents.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">아직 생성된 콘텐츠가 없습니다.</div>
            ) : (
              <div className="divide-y divide-line">
                {contents.slice(0, 6).map((c) => (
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
                        {kstTime(c.createdAt)} · {(c.meta.angle as string) || "기본"} · {c.aiModel}
                      </div>
                    </div>
                    {c.status === "needs_approval" ? (
                      <ApproveButton contentId={c.id} status={c.status} />
                    ) : (
                      <Link href={`/studio/${c.id}`} className="btn btn-ghost btn-sm">
                        열기
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 오른쪽 */}
        <div className="space-y-5">
          <div className="card overflow-hidden">
            <div className="bg-[#171614] px-5 py-4 text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[13px] font-extrabold">
                  <Zap size={15} className="text-[#ff8a5c]" /> 자동 운영 엔진
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold ${sched.enabled ? "bg-accent text-white" : "bg-white/10 text-white/70"}`}>
                  {sched.enabled ? "가동 중" : "꺼짐"}
                </span>
              </div>
              <div className="mt-2 text-[11.5px] leading-relaxed text-white/65">
                45초마다 스스로 점검 → 플랜 생성 → AI 작성·검수 → 자동 승인 → 발행. 플랜이 떨어지면 새 주제로 계속 이어갑니다.
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <RunAutoButton className="btn btn-primary btn-sm" />
                <Link href="/publish" className="btn btn-sm bg-white/10 text-white hover:bg-white/20">
                  제어하기
                </Link>
              </div>
            </div>
            <div className="px-5 py-4 text-[11.5px] leading-relaxed text-muted">
              <div>
                마지막 점검: <b className="text-ink">{sched.lastTick ? kstTime(sched.lastTick) : "아직 없음"}</b>
              </div>
              <div className="mt-1">
                최근 결과: <span className="text-ink">{sched.lastResult || "대기 중"}</span>
              </div>
              <div className="mt-1">
                AI: <span className="text-ink">{ai.label}</span>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="section-title">채널 연결 상태</div>
              <Link href="/settings" className="text-xs font-bold text-accent">
                설정 →
              </Link>
            </div>
            <div className="space-y-2">
              {PRIMARY_CHANNELS.map((ch) => {
                const acc = accounts.find((a) => a.channel === ch);
                return (
                  <div key={ch} className="flex items-center justify-between gap-2 rounded-lg px-1 py-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 rounded-full" style={{ background: CHANNEL_SPECS[ch].color }} />
                      <span className="truncate text-[12.5px] font-bold">{channelName(ch)}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="max-w-[90px] truncate text-[10.5px] text-muted">{acc?.handle || "-"}</span>
                      <StatusBadge status={acc?.status ?? "demo"} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card p-5">
            <div className="section-title mb-3">지금 할 일</div>
            <div className="space-y-2">
              {actions.slice(0, 5).map((a) => (
                <Link
                  key={a.href + a.label}
                  href={a.href}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2.5 hover:border-accent/50 hover:bg-accent-soft/40"
                >
                  <div>
                    <div className="text-[12.5px] font-extrabold group-hover:text-accent">{a.label}</div>
                    <div className="mt-0.5 text-[11px] text-muted">{a.hint}</div>
                  </div>
                  <ArrowRight size={14} className="shrink-0 text-muted group-hover:text-accent" />
                </Link>
              ))}
            </div>
          </div>

          {activity.length > 0 && (
            <div className="card p-5">
              <div className="section-title mb-3">최근 활동</div>
              <div className="space-y-2.5">
                {activity.map((a) => (
                  <div key={a.id} className="flex gap-2.5 text-[11.5px] leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: a.type === "published" ? "#047857" : a.type === "failed" ? "#b91c1c" : "#ef4b25" }} />
                    <div>
                      <div className="text-[#3a3630]">{a.message}</div>
                      <div className="text-[10.5px] text-muted">{kstTime(a.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
