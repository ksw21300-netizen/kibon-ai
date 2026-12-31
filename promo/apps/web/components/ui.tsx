import {
  AtSign,
  FileText,
  Instagram,
  MessagesSquare,
  Search,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import { CHANNEL_SPECS } from "@/lib/channels";
import { STATUS_META } from "@/lib/utils";
import type { ChannelId } from "@/lib/types";

const CHANNEL_ICONS: Record<ChannelId, LucideIcon> = {
  "naver-blog": FileText,
  "naver-cafe": MessagesSquare,
  instagram: Instagram,
  threads: AtSign,
  youtube: Youtube,
  "google-seo": Search,
};

export function ChannelIcon({ channel, size = 16 }: { channel: string; size?: number }) {
  const Icon = CHANNEL_ICONS[channel as ChannelId] ?? FileText;
  return <Icon size={size} />;
}

export function ChannelBadge({ channel, short = false }: { channel: string; short?: boolean }) {
  const spec = CHANNEL_SPECS[channel as ChannelId];
  if (!spec) return <span className="chan-chip bg-surface2 text-muted">{channel}</span>;
  return (
    <span className="chan-chip" style={{ background: spec.soft, color: spec.color }}>
      <ChannelIcon channel={channel} size={12} />
      {short ? spec.short : spec.name}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const meta = STATUS_META[status] ?? { label: status, color: "#6b665e", bg: "#efede7" };
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap"
      style={{ color: meta.color, background: meta.bg }}
    >
      {label ?? meta.label}
    </span>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  const color = score >= 90 ? "#047857" : score >= 75 ? "#b45309" : "#b91c1c";
  const bg = score >= 90 ? "#e2f7f3" : score >= 75 ? "#fef3e2" : "#fdeaea";
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold"
      style={{ color, background: bg }}
      title="AI 검수 점수"
    >
      검수 {Math.round(score)}점
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  desc,
  actions,
}: {
  eyebrow?: string;
  title: string;
  desc?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        {eyebrow && (
          <div className="mb-1.5 text-[11px] font-extrabold tracking-[0.14em] text-accent">{eyebrow}</div>
        )}
        <h1 className="text-[26px] md:text-[30px] font-extrabold tracking-tight leading-tight">{title}</h1>
        {desc && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  desc,
  action,
}: {
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-12 text-center">
      <div className="text-[15px] font-bold">{title}</div>
      {desc && <div className="mt-1.5 max-w-md text-sm text-muted">{desc}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="card px-5 py-4">
      <div className="text-xs font-bold text-muted">{label}</div>
      <div className={`mt-1.5 text-[26px] font-extrabold tracking-tight leading-none ${accent ? "text-accent" : ""}`}>
        {value}
      </div>
      {sub && <div className="mt-2 text-xs text-muted leading-relaxed">{sub}</div>}
    </div>
  );
}

export function Thumb({
  src,
  alt,
  className = "",
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-surface2 text-[11px] font-bold text-muted ${className}`}>
        이미지 없음
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={`object-cover ${className}`} loading="lazy" />;
}

export function Divider() {
  return <div className="my-5 h-px w-full bg-line" />;
}
