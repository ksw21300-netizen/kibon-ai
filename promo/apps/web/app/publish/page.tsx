import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, Settings2, Send } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import {
  getAllSettings,
  listAccounts,
  listActivity,
  listContents,
  listPublications,
} from "@/lib/store";
import { schedulerInfo } from "@/lib/scheduler";
import { CHANNEL_SPECS, PRIMARY_CHANNELS, channelName } from "@/lib/channels";
import { kstTime } from "@/lib/utils";
import { ChannelBadge, PageHeader, StatusBadge, Thumb } from "@/components/ui";
import { ApproveButton, PublishButton, RetryButton } from "@/components/ClientInteractions";
import PublishControls from "@/components/PublishControls";

export const dynamic = "force-dynamic";

const MODE_LABEL: Record<string, string> = {
  preview: "미리보기",
  api: "공식 API",
  browser: "브라우저 자동화",
  manual: "수동",
};

export default async function PublishPage() {
  const { client } = await getCurrentClient();
  const settings = getAllSettings();
  const sched = schedulerInfo();
  const contents = listContents({ clientId: client.id });
  const contentMap = new Map(contents.map((c) => [c.id, c]));
  const publications = listPublications({ clientId: client.id, limit: 40 });
  const accounts = listAccounts(client.id);
  const activity = listActivity(client.id, 12);

  const approved = contents.filter((c) => c.status === "approved");
  const needsApproval = contents.filter((c) => c.status === "needs_approval");
  const failedCount = publications.filter((p) => p.status === "failed").length;
  const publishedCount = publications.filter((p) => p.status === "published").length;

  return (
    <div>
      <PageHeader
        eyebrow="PUBLISH"
        title="배포 센터"
        desc="자동 운영을 제어하고, 승인된 콘텐츠를 실제 채널 또는 미리보기로 발행합니다. 실패한 발행은 오류와 스크린샷을 확인한 뒤 재시도하거나 ZIP으로 내보내 수동 게시하세요."
        actions={
          <Link href="/settings" className="btn btn-outline">
            <Settings2 size={14} /> 채널 계정 설정
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="card px-5 py-4">
          <div className="text-xs font-bold text-muted">발행 완료</div>
          <div className="mt-1.5 text-[26px] font-extrabold leading-none text-ok">{publishedCount}</div>
        </div>
        <div className="card px-5 py-4">
          <div className="text-xs font-bold text-muted">승인 후 발행 대기</div>
          <div className="mt-1.5 text-[26px] font-extrabold leading-none text-accent">{approved.length}</div>
        </div>
        <div className="card px-5 py-4">
          <div className="text-xs font-bold text-muted">승인 대기</div>
          <div className="mt-1.5 text-[26px] font-extrabold leading-none">{needsApproval.length}</div>
        </div>
        <div className="card px-5 py-4">
          <div className="text-xs font-bold text-muted">발행 실패</div>
          <div className="mt-1.5 text-[26px] font-extrabold leading-none text-danger">{failedCount}</div>
          <div className="mt-1 text-[11px] text-muted">마지막 자동 점검 {sched.lastTick ? kstTime(sched.lastTick) : "-"}</div>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <PublishControls
          enabled={sched.enabled}
          mode={settings.auto_mode || "preview"}
          dailyTarget={Number(settings.auto_daily_target || 3)}
          useAi={settings.auto_use_ai !== "false"}
        />

        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="section-title">채널 계정 연결 현황</div>
            <Link href="/settings" className="text-xs font-bold text-accent">
              연결 관리 →
            </Link>
          </div>
          <div className="space-y-2">
            {PRIMARY_CHANNELS.map((ch) => {
              const acc = accounts.find((a) => a.channel === ch);
              const status = acc?.status ?? "demo";
              return (
                <div key={ch} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CHANNEL_SPECS[ch].color }} />
                    <span className="truncate text-[12.5px] font-extrabold">{channelName(ch)}</span>
                    <span className="hidden truncate text-[11px] text-muted sm:inline">{acc?.handle || ""}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="hidden rounded-full bg-surface2 px-2 py-0.5 text-[10px] font-bold text-muted md:inline">
                      {CHANNEL_SPECS[ch].tier === "api" ? "API" : CHANNEL_SPECS[ch].tier === "browser" ? "브라우저" : "내보내기"}
                    </span>
                    <StatusBadge status={status} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 text-[11px] leading-relaxed text-muted">
            연결된 계정이 없어도 ‘미리보기 발행’으로 전체 루프가 작동합니다. 실제 게시는 상태가 ‘연결됨’이고 발행 방식이 ‘실제 채널’일 때 시도됩니다.
          </div>
        </div>
      </div>

      {/* 발행 대기 */}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="card p-5 md:p-6">
          <div className="mb-1 flex items-center gap-2">
            <Send size={15} className="text-accent" />
            <div className="section-title">발행 대기 ({approved.length})</div>
          </div>
          <div className="mb-3 text-[11.5px] text-muted">승인 완료된 콘텐츠입니다. 자동 운영이 켜져 있으면 다음 점검 때 자동으로 발행됩니다.</div>
          {approved.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted">발행 대기 중인 콘텐츠가 없습니다.</div>
          ) : (
            <div className="divide-y divide-line">
              {approved.map((c) => (
                <div key={c.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Link href={`/studio/${c.id}`} className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-line">
                    <Thumb src={c.images[0]} alt={c.title} className="h-full w-full" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <ChannelBadge channel={c.channel} short />
                      <span className="text-[10.5px] text-muted">{c.meta.angle as string}</span>
                    </div>
                    <Link href={`/studio/${c.id}`} className="mt-0.5 block truncate text-[12.5px] font-bold hover:text-accent">
                      {c.title}
                    </Link>
                  </div>
                  <PublishButton contentId={c.id} mode="auto" label="발행" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 md:p-6">
          <div className="mb-1 flex items-center gap-2">
            <Clock size={15} className="text-warn" />
            <div className="section-title">승인 대기 ({needsApproval.length})</div>
          </div>
          <div className="mb-3 text-[11.5px] text-muted">검수에서 경고·실패가 있거나 자동 승인 기준(80점)에 못 미친 콘텐츠입니다. 승인하면 발행 대기로 이동합니다.</div>
          {needsApproval.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-muted">승인 대기 중인 콘텐츠가 없습니다.</div>
          ) : (
            <div className="divide-y divide-line">
              {needsApproval.map((c) => (
                <div key={c.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Link href={`/studio/${c.id}`} className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-line">
                    <Thumb src={c.images[0]} alt={c.title} className="h-full w-full" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <ChannelBadge channel={c.channel} short />
                      <span className="text-[10.5px] font-bold text-muted">검수 {Math.round(c.score)}점</span>
                    </div>
                    <Link href={`/studio/${c.id}`} className="mt-0.5 block truncate text-[12.5px] font-bold hover:text-accent">
                      {c.title}
                    </Link>
                  </div>
                  <ApproveButton contentId={c.id} status={c.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 발행 큐 */}
      <div className="card mt-5 overflow-hidden">
        <div className="flex items-center justify-between px-5 pb-3 pt-5 md:px-6">
          <div className="section-title">발행 기록 · 큐 ({publications.length})</div>
          <Link href="/analytics" className="text-xs font-bold text-accent">
            성과 분석 →
          </Link>
        </div>
        {publications.length === 0 ? (
          <div className="px-6 pb-8 pt-2 text-center text-sm text-muted">아직 발행 기록이 없습니다.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[12.5px]">
              <thead className="border-y border-line bg-surface2/60 text-[11px] font-extrabold text-muted">
                <tr>
                  <th className="px-5 py-2.5 md:px-6">콘텐츠</th>
                  <th className="px-3 py-2.5">채널</th>
                  <th className="px-3 py-2.5">방식</th>
                  <th className="px-3 py-2.5">상태</th>
                  <th className="px-3 py-2.5">발행 시각</th>
                  <th className="px-3 py-2.5">링크 / 오류</th>
                  <th className="px-3 py-2.5 md:px-6" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {publications.map((p) => {
                  const c = contentMap.get(p.contentId);
                  return (
                    <tr key={p.id} className="align-middle hover:bg-surface2/30">
                      <td className="max-w-[260px] px-5 py-3 md:px-6">
                        <Link href={`/studio/${p.contentId}`} className="block truncate font-bold hover:text-accent">
                          {c?.title ?? p.contentId}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <ChannelBadge channel={p.channel} short />
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-bold text-[#4f4a42]">
                          {MODE_LABEL[p.mode] ?? p.mode}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[11.5px] text-muted">
                        {p.publishedAt ? kstTime(p.publishedAt) : "-"}
                      </td>
                      <td className="max-w-[260px] px-3 py-3">
                        {p.error ? (
                          <span className="flex items-start gap-1 text-[11.5px] leading-snug text-danger">
                            <AlertCircle size={13} className="mt-0.5 shrink-0" /> <span className="line-clamp-2">{p.error}</span>
                          </span>
                        ) : p.externalUrl ? (
                          <a
                            href={p.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-bold text-accent hover:underline"
                          >
                            <ExternalLink size={12} /> {p.mode === "preview" ? "미리보기 페이지" : p.externalUrl.replace(/^https?:\/\//, "")}
                          </a>
                        ) : (
                          <span className="text-[11.5px] text-muted">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 md:px-6">
                        {p.status === "failed" && <RetryButton publicationId={p.id} />}
                        {p.status === "published" && p.mode === "preview" && (
                          <Link href={`/p/${p.contentId}`} className="btn btn-ghost btn-sm">
                            열기
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 활동 로그 */}
      <div className="card mt-5 p-5 md:p-6">
        <div className="section-title mb-3">최근 활동 로그</div>
        {activity.length === 0 ? (
          <div className="text-sm text-muted">활동 기록이 없습니다.</div>
        ) : (
          <div className="space-y-2.5">
            {activity.map((a) => (
              <div key={a.id} className="flex items-start gap-2.5 text-[12px] leading-relaxed">
                {a.type === "published" ? (
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" />
                ) : a.type === "failed" ? (
                  <AlertCircle size={14} className="mt-0.5 shrink-0 text-danger" />
                ) : (
                  <Clock size={14} className="mt-0.5 shrink-0 text-muted" />
                )}
                <div className="flex-1">
                  <span className="text-[#3a3630]">{a.message}</span>
                  <span className="ml-2 text-[11px] text-muted">{kstTime(a.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
