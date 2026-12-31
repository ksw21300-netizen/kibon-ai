import Link from "next/link";
import { BarChart3, Lightbulb, TrendingUp, Trophy } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAnalytics } from "@/lib/insights";
import { formatNumber, kstTime } from "@/lib/utils";
import { ChannelBadge, PageHeader, StatCard, Thumb } from "@/components/ui";
import { RefreshMetricsButton as RefreshBtn } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const { client } = await getCurrentClient();
  const data = getAnalytics(client.id);
  const maxViews = Math.max(1, ...data.daily.map((d) => d.views));
  const hasRows = data.rows.length > 0;

  return (
    <div>
      <PageHeader
        eyebrow="ANALYTICS"
        title="성과 분석"
        desc="채널별 성과와 승리 패턴을 자동 추출합니다. 이 인사이트는 다음 캠페인 기획과 콘텐츠 생성에 반영할 수 있는 ‘학습 루프’의 입력값입니다."
        actions={<RefreshBtn />}
      />

      {data.simulated && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#f5e2b8] bg-[#fff8e8] px-4 py-2.5 text-[12px] leading-relaxed text-[#7a5a17]">
          <BarChart3 size={14} className="mt-0.5 shrink-0" />
          <span>
            <b>미리보기 발행의 시뮬레이션 지표가 포함되어 있습니다.</b> 실제 계정을 연결해 발행하면 해당 채널의 실제 지표를 수집하는 단계(Phase 2)로 전환됩니다. 현재 수치는 가상 수치이며, 지표 새로고침을 누르면 시간 경과에 따라 갱신됩니다.
          </span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="총 조회수" value={formatNumber(data.totals.views)} sub={`발행 콘텐츠 ${data.totals.published}개 기준`} accent />
        <StatCard label="총 참여 (좋아요·저장·댓글·공유)" value={formatNumber(data.totals.engagement)} sub={`평균 참여율 ${data.totals.engagementRate}%`} />
        <StatCard label="클릭" value={formatNumber(data.totals.clicks)} sub="프로필·링크·검색 결과 클릭 추정" />
        <StatCard label="전환" value={formatNumber(data.totals.conversions)} sub="구매·예약·문의 등 전환 추정" />
      </div>

      {!hasRows ? (
        <div className="card mt-5 flex flex-col items-center justify-center px-6 py-16 text-center">
          <BarChart3 size={28} className="text-muted" />
          <div className="mt-3 text-[15px] font-extrabold">아직 성과 데이터가 없습니다</div>
          <div className="mt-1 text-[12.5px] text-muted">콘텐츠를 발행하면 지표가 쌓이고, 여기에서 승리 패턴이 자동으로 추출됩니다.</div>
          <Link href="/publish" className="btn btn-primary btn-sm mt-4">
            배포 센터로 가기
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <div className="card p-5 md:p-6 lg:col-span-2">
              <div className="mb-1 flex items-center gap-2">
                <TrendingUp size={15} className="text-accent" />
                <div className="section-title">최근 7일 조회수 추이</div>
              </div>
              <div className="mb-4 text-[11.5px] text-muted">발행일(또는 지표 캡처일) 기준 KST 일별 집계</div>
              <div className="flex h-44 items-end gap-2 sm:gap-4">
                {data.daily.map((d) => {
                  const h = Math.max(4, Math.round((d.views / maxViews) * 100));
                  return (
                    <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="text-[10.5px] font-extrabold text-[#4f4a42]">{d.views > 0 ? formatNumber(d.views) : ""}</div>
                      <div className="flex h-32 w-full items-end">
                        <div
                          className="w-full rounded-t-lg bg-gradient-to-t from-accent to-[#ff9a6b] transition-all"
                          style={{ height: `${h}%` }}
                          title={`${d.date}: 조회 ${d.views.toLocaleString()} · 참여 ${d.engagement.toLocaleString()}`}
                        />
                      </div>
                      <div className="text-[10.5px] font-bold text-muted">{d.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card p-5 md:p-6">
              <div className="mb-1 flex items-center gap-2">
                <Lightbulb size={15} className="text-accent" />
                <div className="section-title">승리 패턴</div>
              </div>
              <div className="mb-3 text-[11.5px] text-muted">데이터에서 자동 추출한 인사이트</div>
              {data.insights.length === 0 ? (
                <div className="text-[12.5px] text-muted">아직 추출할 패턴이 없습니다.</div>
              ) : (
                <div className="space-y-2.5">
                  {data.insights.map((ins, i) => (
                    <div key={i} className="rounded-xl border border-line bg-surface2/40 px-3 py-2.5 text-[12px] leading-relaxed text-[#3f3a33]">
                      <span className="mr-1.5 font-extrabold text-accent">{i + 1}.</span>
                      {ins}
                    </div>
                  ))}
                </div>
              )}
              {data.recommendations.length > 0 && (
                <div className="mt-4">
                  <div className="text-[11.5px] font-extrabold text-muted">다음 액션 추천</div>
                  <ul className="mt-1.5 space-y-1.5 text-[12px] leading-relaxed text-[#3f3a33]">
                    {data.recommendations.map((r, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="text-accent">→</span>
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div className="card overflow-hidden">
              <div className="section-title px-5 pb-3 pt-5 md:px-6">채널별 성과</div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-[12.5px]">
                  <thead className="border-y border-line bg-surface2/60 text-[11px] font-extrabold text-muted">
                    <tr>
                      <th className="px-5 py-2.5 md:px-6">채널</th>
                      <th className="px-3 py-2.5 text-right">콘텐츠</th>
                      <th className="px-3 py-2.5 text-right">조회</th>
                      <th className="px-3 py-2.5 text-right">참여</th>
                      <th className="px-3 py-2.5 text-right">참여율</th>
                      <th className="px-3 py-2.5 text-right">클릭</th>
                      <th className="px-3 py-2.5 text-right">전환</th>
                      <th className="px-5 py-2.5 text-right md:px-6">평균 순위</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.byChannel.map((ch) => (
                      <tr key={ch.channel} className="hover:bg-surface2/30">
                        <td className="px-5 py-3 md:px-6">
                          <ChannelBadge channel={ch.channel} />
                        </td>
                        <td className="px-3 py-3 text-right font-bold">{ch.contents}</td>
                        <td className="px-3 py-3 text-right font-extrabold">{formatNumber(ch.views)}</td>
                        <td className="px-3 py-3 text-right">{formatNumber(ch.engagement)}</td>
                        <td className="px-3 py-3 text-right font-bold text-accent">{ch.engagementRate}%</td>
                        <td className="px-3 py-3 text-right">{formatNumber(ch.clicks)}</td>
                        <td className="px-3 py-3 text-right">{formatNumber(ch.conversions)}</td>
                        <td className="px-5 py-3 text-right md:px-6">{ch.avgRank != null ? `${ch.avgRank}위` : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card p-5 md:p-6">
              <div className="mb-1 flex items-center gap-2">
                <Trophy size={15} className="text-accent" />
                <div className="section-title">톱 콘텐츠</div>
              </div>
              <div className="mb-3 text-[11.5px] text-muted">조회수 기준 상위 콘텐츠 — 성공 공식을 복제하세요</div>
              <div className="space-y-3">
                {data.top.map((r, i) => (
                  <div key={r.content.id} className="flex items-center gap-3">
                    <span className="w-4 shrink-0 text-center text-[13px] font-black text-muted">{i + 1}</span>
                    <Link href={`/studio/${r.content.id}`} className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-line">
                      <Thumb src={r.content.images[0]} alt={r.content.title} className="h-full w-full" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <ChannelBadge channel={r.content.channel} short />
                        <span className="text-[10.5px] text-muted">{r.content.meta.angle as string}</span>
                      </div>
                      <Link href={`/studio/${r.content.id}`} className="mt-0.5 block truncate text-[12.5px] font-bold hover:text-accent">
                        {r.content.title}
                      </Link>
                      <div className="mt-0.5 text-[10.5px] text-muted">
                        조회 {formatNumber(r.metric.views)} · 참여율{" "}
                        {r.metric.views ? (((r.metric.likes + r.metric.saves + r.metric.comments + r.metric.shares) / r.metric.views) * 100).toFixed(1) : 0}%
                        {r.metric.rank != null && ` · 검색 ${r.metric.rank}위`}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[10.5px] text-muted">
                      {r.publication?.publishedAt ? kstTime(r.publication.publishedAt) : "-"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
