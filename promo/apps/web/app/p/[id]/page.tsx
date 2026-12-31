import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Globe } from "lucide-react";
import { getCurrentClient } from "@/lib/context";
import { getAsset, getContent, listPublications } from "@/lib/store";
import { kstTime } from "@/lib/utils";
import { ChannelBadge, StatusBadge } from "@/components/ui";
import ContentPreview from "@/components/ContentPreview";

export const dynamic = "force-dynamic";

export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const content = getContent(id);
  if (!content) notFound();
  const { client } = await getCurrentClient();
  const asset = getAsset(content.assetId);
  const publications = listPublications({ contentId: content.id });
  const published = publications.find((p) => p.status === "published");
  const isExternal = !!published && published.mode !== "preview" && !!published.externalUrl;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={`/studio/${content.id}`} className="inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-accent">
          <ArrowLeft size={13} /> 스튜디오로 돌아가기
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <ChannelBadge channel={content.channel} />
          <StatusBadge status={content.status} />
        </div>
      </div>

      <div className="mb-5 rounded-2xl border border-line bg-surface px-4 py-3 text-[12px] leading-relaxed text-muted">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1 font-bold text-ink">
            <Globe size={13} className="text-accent" /> {isExternal ? "실제 채널 발행 기록" : "NOVIS PROMO 미리보기 발행"}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays size={13} /> {published?.publishedAt ? kstTime(published.publishedAt) : kstTime(content.updatedAt)}
          </span>
          <span>{client.name} · {asset?.name ?? "상품"}</span>
        </div>
        {isExternal ? (
          <div className="mt-1.5">
            실제 게시 URL:{" "}
            <a href={published!.externalUrl!} target="_blank" rel="noreferrer" className="font-bold text-accent underline">
              {published!.externalUrl}
            </a>
          </div>
        ) : (
          <div className="mt-1.5">
            이 페이지는 미리보기 발행본입니다. 설정에서 채널 계정을 연결하고 ‘실제 채널 발행’ 모드로 바꾸면 네이버 블로그·카페, 인스타그램, 스레드 등 실제 채널에 게시됩니다.
          </div>
        )}
      </div>

      <ContentPreview content={content} brandName={client.name} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
        <span>콘텐츠 ID: {content.id}</span>
        <a href={`/api/export?contentId=${content.id}`} className="font-bold text-accent">
          이 콘텐츠 ZIP으로 내보내기 →
        </a>
      </div>
    </div>
  );
}
