import { listContents, listLatestMetrics, listPublications } from "./store";
import { CHANNEL_SPECS, channelName } from "./channels";
import { kstDateAdd } from "./utils";
import type { ContentItem, MetricSnapshot, Publication } from "./types";

export interface AnalyticsRow {
  content: ContentItem;
  publication: Publication | null;
  metric: MetricSnapshot;
}

export interface ChannelAgg {
  channel: string;
  name: string;
  color: string;
  contents: number;
  views: number;
  likes: number;
  saves: number;
  comments: number;
  shares: number;
  clicks: number;
  conversions: number;
  engagement: number;
  engagementRate: number;
  avgRank: number | null;
}

export interface AnalyticsData {
  totals: {
    views: number;
    engagement: number;
    clicks: number;
    conversions: number;
    engagementRate: number;
    published: number;
  };
  byChannel: ChannelAgg[];
  rows: AnalyticsRow[];
  daily: { date: string; label: string; views: number; engagement: number }[];
  top: AnalyticsRow[];
  insights: string[];
  recommendations: string[];
  simulated: boolean;
}

function kstDayOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function kstHourOf(iso: string): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", hour12: false }).format(
      new Date(iso),
    ),
  );
}

export function getAnalytics(clientId: string): AnalyticsData {
  const contents = listContents({ clientId });
  const contentMap = new Map(contents.map((c) => [c.id, c]));
  const metrics = listLatestMetrics(clientId);
  const pubs = listPublications({ clientId });
  const pubByContent = new Map<string, Publication>();
  for (const p of pubs) {
    if (p.status === "published" && !pubByContent.has(p.contentId)) pubByContent.set(p.contentId, p);
  }

  const rows: AnalyticsRow[] = metrics
    .map((m) => {
      const content = contentMap.get(m.contentId);
      if (!content) return null;
      return { content, metric: m, publication: pubByContent.get(m.contentId) ?? null };
    })
    .filter((r): r is AnalyticsRow => r !== null);

  const total = (key: "views" | "likes" | "saves" | "comments" | "shares" | "clicks" | "conversions") =>
    rows.reduce((sum, r) => sum + (r.metric[key] || 0), 0);

  const views = total("views");
  const engagement = total("likes") + total("saves") + total("comments") + total("shares");
  const clicks = total("clicks");
  const conversions = total("conversions");

  const channelMap = new Map<string, ChannelAgg>();
  for (const r of rows) {
    const ch = r.content.channel;
    const spec = CHANNEL_SPECS[ch];
    let agg = channelMap.get(ch);
    if (!agg) {
      agg = {
        channel: ch,
        name: spec?.name ?? ch,
        color: spec?.color ?? "#78736a",
        contents: 0,
        views: 0,
        likes: 0,
        saves: 0,
        comments: 0,
        shares: 0,
        clicks: 0,
        conversions: 0,
        engagement: 0,
        engagementRate: 0,
        avgRank: null,
      };
      channelMap.set(ch, agg);
    }
    agg.contents += 1;
    agg.views += r.metric.views;
    agg.likes += r.metric.likes;
    agg.saves += r.metric.saves;
    agg.comments += r.metric.comments;
    agg.shares += r.metric.shares;
    agg.clicks += r.metric.clicks;
    agg.conversions += r.metric.conversions;
    if (r.metric.rank != null) {
      agg.avgRank = agg.avgRank == null ? r.metric.rank : (agg.avgRank + r.metric.rank) / 2;
    }
  }
  const byChannel = Array.from(channelMap.values()).map((a) => {
    const engagement = a.likes + a.saves + a.comments + a.shares;
    return {
      ...a,
      engagement,
      engagementRate: a.views ? +(engagement / a.views * 100).toFixed(2) : 0,
      avgRank: a.avgRank == null ? null : +a.avgRank.toFixed(1),
    };
  });
  byChannel.sort((a, b) => b.views - a.views);

  const days = Array.from({ length: 7 }, (_, i) => kstDateAdd(-(6 - i)));
  const daily = days.map((date) => {
    const dayRows = rows.filter((r) => kstDayOf(r.publication?.publishedAt || r.content.publishedAt || r.metric.capturedAt) === date);
    return {
      date,
      label: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`,
      views: dayRows.reduce((s, r) => s + r.metric.views, 0),
      engagement: dayRows.reduce((s, r) => s + r.metric.likes + r.metric.saves + r.metric.comments + r.metric.shares, 0),
    };
  });

  const top = [...rows].sort((a, b) => b.metric.views - a.metric.views).slice(0, 6);

  /* ---- 승리 패턴 추출 ---- */
  const insights: string[] = [];
  const recommendations: string[] = [];

  if (rows.length) {
    const bestEng = [...byChannel].sort((a, b) => b.engagementRate - a.engagementRate)[0];
    if (bestEng) {
      insights.push(
        `${bestEng.name} 평균 참여율 ${bestEng.engagementRate}%로 가장 반응이 좋습니다 (조회 ${bestEng.views.toLocaleString()}회 · 콘텐츠 ${bestEng.contents}개).`,
      );
    }
    const bestViewsCh = byChannel[0];
    if (bestViewsCh) {
      insights.push(`${bestViewsCh.name}이(가) 총 조회 ${bestViewsCh.views.toLocaleString()}회로 유입을 가장 많이 만들었습니다.`);
    }

    const byAngle = new Map<string, { views: number; n: number }>();
    for (const r of rows) {
      const angle = (r.content.meta.angle as string) || "기본";
      const cur = byAngle.get(angle) ?? { views: 0, n: 0 };
      cur.views += r.metric.views;
      cur.n += 1;
      byAngle.set(angle, cur);
    }
    const topAngle = Array.from(byAngle.entries()).sort((a, b) => b[1].views / b[1].n - a[1].views / a[1].n)[0];
    if (topAngle) {
      insights.push(
        `‘${topAngle[0]}’ 앵글의 평균 조회수가 ${Math.round(topAngle[1].views / topAngle[1].n).toLocaleString()}회로 가장 높습니다.`,
      );
    }

    const byKeyword = new Map<string, number>();
    for (const r of rows) {
      const kw = (r.content.meta.keyword as string) || "";
      if (!kw) continue;
      byKeyword.set(kw, (byKeyword.get(kw) ?? 0) + r.metric.views);
    }
    const topKw = Array.from(byKeyword.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topKw) {
      insights.push(`‘${topKw[0]}’ 키워드 콘텐츠가 총 ${topKw[1].toLocaleString()}회 조회로 가장 큰 유입을 만들었습니다.`);
    }

    const shortTitles = rows.filter((r) => r.content.title.length <= 32);
    const longTitles = rows.filter((r) => r.content.title.length > 32);
    if (shortTitles.length && longTitles.length) {
      const avgS = shortTitles.reduce((s, r) => s + r.metric.views, 0) / shortTitles.length;
      const avgL = longTitles.reduce((s, r) => s + r.metric.views, 0) / longTitles.length;
      insights.push(
        avgS >= avgL
          ? `32자 이하 제목의 평균 조회수(${Math.round(avgS).toLocaleString()})가 더 높습니다. 제목은 짧고 선명하게.`
          : `긴 제목(33자 이상)의 평균 조회수(${Math.round(avgL).toLocaleString()})가 더 높습니다. 키워드를 앞에 두고 정보량을 살리세요.`,
      );
    }

    const byHour = new Map<number, { views: number; n: number }>();
    for (const r of rows) {
      const iso = r.publication?.publishedAt || r.content.publishedAt;
      if (!iso) continue;
      const h = kstHourOf(iso);
      const cur = byHour.get(h) ?? { views: 0, n: 0 };
      cur.views += r.metric.views;
      cur.n += 1;
      byHour.set(h, cur);
    }
    const topHour = Array.from(byHour.entries()).sort((a, b) => b[1].views / b[1].n - a[1].views / a[1].n)[0];
    if (topHour) {
      insights.push(`${topHour[0]}시대 발행 콘텐츠의 평균 조회수가 가장 높습니다. 자동 발행 시간대를 이 구간으로 모아보세요.`);
    }

    const ranks = rows.filter((r) => r.metric.rank != null);
    if (ranks.length) {
      const bestRank = ranks.reduce((best, r) => ((r.metric.rank ?? 99) < (best.metric.rank ?? 99) ? r : best));
      insights.push(
        `검색 순위 최고 기록은 ${bestRank.metric.rank}위 (${channelName(bestRank.content.channel)} · ${bestRank.content.meta.keyword || bestRank.content.title.slice(0, 20)}).`,
      );
    }

    if (bestEng) {
      recommendations.push(
        `${bestEng.name} 비중을 늘리고, ${topAngle ? `‘${topAngle[0]}’ 앵글` : "반응 좋은 앵글"}을 주력으로 다음 캠페인을 설계하세요.`,
      );
    }
    if (topKw) {
      recommendations.push(
        `‘${topKw[0]}’을(를) 중심 키워드로 고정하고, 변형 키워드 콘텐츠를 3~4편 더 발행해 주제 권위를 쌓으세요.`,
      );
    }
    const pending = contents.filter((c) => c.status === "needs_approval" || c.status === "approved").length;
    if (pending > 0) {
      recommendations.push(`발행 대기·승인 대기 콘텐츠 ${pending}건을 처리하면 이번 주 발행량을 바로 늘릴 수 있습니다.`);
    }
  }

  return {
    totals: {
      views,
      engagement,
      clicks,
      conversions,
      engagementRate: views ? +(engagement / views * 100).toFixed(2) : 0,
      published: pubs.filter((p) => p.status === "published").length,
    },
    byChannel,
    rows,
    daily,
    top,
    insights,
    recommendations,
    simulated: rows.some((r) => r.metric.simulated === 1),
  };
}
