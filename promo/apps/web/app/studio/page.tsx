import Link from "next/link";
import { Sparkles } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { listAssets, listContents } from "@/lib/store";
import { PRIMARY_CHANNELS, CHANNEL_SPECS } from "@/lib/channels";
import type { ChannelId } from "@/lib/types";
import { formatLabel, kstTime, truncate } from "@/lib/utils";
import { ChannelBadge, PageHeader, ScoreBadge, StatusBadge, Thumb } from "@/components/ui";
import { ApproveButton, QuickGenerate } from "@/components/ClientInteractions";

export const dynamic = "force-dynamic";

const STATUS_TABS: { value: string; label: string }[] = [
  { value: "", label: "전체" },
  { value: "needs_approval", label: "승인 대기" },
  { value: "approved", label: "승인 완료" },
  { value: "published", label: "발행 완료" },
];

const VALID_STATUS = new Set(["draft", "review", "needs_approval", "approved", "published", "failed"]);

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ channel?: string; status?: string; campaignId?: string }>;
}) {
  const sp = await searchParams;
  const { client } = await getCurrentClient();
  const assets = listAssets(client.id);
  const channel = PRIMARY_CHANNELS.includes(sp.channel as ChannelId) ? (sp.channel as ChannelId) : undefined;
  const status = sp.status && VALID_STATUS.has(sp.status) ? sp.status : undefined;
  const campaignId = sp.campaignId || undefined;

  const contents = listContents({
    clientId: client.id,
    channel,
    status,
    campaignId,
  });
  const all = listContents({ clientId: client.id });
  const counts = {
    all: all.length,
    needs_approval: all.filter((c) => c.status === "needs_approval").length,
    approved: all.filter((c) => c.status === "approved").length,
    published: all.filter((c) => c.status === "published").length,
  };

  function href(next: { channel?: string; status?: string }) {
    const params = new URLSearchParams();
    const ch = next.channel !== undefined ? next.channel : channel ?? "";
    const st = next.status !== undefined ? next.status : status ?? "";
    if (ch) params.set("channel", ch);
    if (st) params.set("status", st);
    if (campaignId) params.set("campaignId", campaignId);
    const q = params.toString();
    return `/studio${q ? `?${q}` : ""}`;
  }

  return (
    <div>
      <PageHeader
        eyebrow="STUDIO"
        title="콘텐츠 스튜디오"
        desc="6개 채널의 초안을 생성·검수·수정·승인하는 작업대입니다. 모든 초안은 채널 규격과 compliance 검수를 통과해야 발행 대기로 올라갑니다."
        actions={
          <Link href="/publish" className="btn btn-outline">
            배포 센터로 →
          </Link>
        }
      />

      {assets.length > 0 && (
        <div className="mb-5">
          <QuickGenerate assets={assets.map((a) => ({ id: a.id, name: a.name }))} />
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <Link
            href={href({ channel: "" })}
            className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${!channel ? "bg-ink text-white" : "bg-surface text-[#4f4a42] hover:bg-surface2"}`}
          >
            전체 채널
          </Link>
          {PRIMARY_CHANNELS.map((ch) => (
            <Link
              key={ch}
              href={href({ channel: ch })}
              className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                channel === ch ? "text-white" : "text-[#4f4a42] hover:brightness-95"
              }`}
              style={channel === ch ? { background: CHANNEL_SPECS[ch].color } : { background: CHANNEL_SPECS[ch].soft }}
            >
              {CHANNEL_SPECS[ch].name}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((t) => (
            <Link
              key={t.value}
              href={href({ status: t.value })}
              className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                (status ?? "") === t.value ? "bg-accent text-white" : "border border-line bg-surface text-[#4f4a42] hover:border-accent/40"
              }`}
            >
              {t.label}
              {t.value && ` ${counts[t.value as keyof typeof counts]}`}
            </Link>
          ))}
        </div>
      </div>

      {campaignId && (
        <div className="mb-4 flex items-center gap-2 text-[12px] text-muted">
          <span>캠페인 필터 적용 중</span>
          <Link href={href({})} className="font-bold text-accent">
            필터 해제
          </Link>
        </div>
      )}

      {contents.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
          <Sparkles size={26} className="text-muted" />
          <div className="mt-3 text-[15px] font-extrabold">조건에 맞는 콘텐츠가 없습니다</div>
          <div className="mt-1 text-[12.5px] text-muted">위의 빠른 생성으로 새 콘텐츠를 만들거나, 필터를 바꿔 보세요.</div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {contents.map((c) => (
            <div key={c.id} className="card flex flex-col overflow-hidden">
              <Link href={`/studio/${c.id}`} className="relative block aspect-[4/3] overflow-hidden bg-surface2">
                <Thumb src={c.images[0]} alt={c.title} className="h-full w-full object-bottom" />
                <div className="absolute left-3 top-3">
                  <ChannelBadge channel={c.channel} short />
                </div>
                <div className="absolute right-3 top-3">
                  <StatusBadge status={c.status} />
                </div>
              </Link>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <ScoreBadge score={c.score} />
                  <span className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-bold text-muted">{c.meta.angle as string}</span>
                  <span className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-bold text-muted">{formatLabel(c.format)}</span>
                </div>
                <Link href={`/studio/${c.id}`} className="mt-2 line-clamp-2 text-[15px] font-extrabold leading-snug tracking-tight hover:text-accent">
                  {c.title}
                </Link>
                <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted">{truncate(c.body.replace(/[#*>\-\n]/g, " "), 110)}</p>
                <div className="mt-2 text-[11px] text-muted">
                  “{c.meta.keyword as string}” · {kstTime(c.createdAt)} · {c.aiModel}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <Link href={`/studio/${c.id}`} className="btn btn-outline btn-sm">
                    편집·검수
                  </Link>
                  <div className="flex items-center gap-1.5">
                    {c.status === "needs_approval" && <ApproveButton contentId={c.id} status={c.status} />}
                    {c.status === "published" && (
                      <Link href={`/p/${c.id}`} className="btn btn-ghost btn-sm">
                        미리보기
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
