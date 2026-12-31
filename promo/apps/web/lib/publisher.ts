import {
  addActivity,
  getAccount,
  getAsset,
  getContent,
  getSetting,
  insertMetric,
  insertPublication,
  listLatestMetrics,
  listPublications,
  updateContent,
  updatePublication,
} from "./store";
import { publishInstagram, publishNaverBlog, publishNaverCafe, publishThreads } from "./adapters";
import { channelName } from "./channels";
import { hashStr, nowIso } from "./utils";
import type { ChannelId, ContentItem, Publication } from "./types";

const BASE_VIEWS: Record<ChannelId, number> = {
  "naver-blog": 1850,
  "naver-cafe": 430,
  instagram: 1320,
  threads: 560,
  youtube: 780,
  "google-seo": 510,
};

export function simulateMetricsForContent(content: ContentItem) {
  const h = hashStr(content.id + content.channel);
  const base = BASE_VIEWS[content.channel] ?? 500;
  const scoreFactor = 0.6 + (Math.max(40, content.score) / 100) * 0.8;
  const views = Math.round(base * (0.7 + (h % 90) / 100) * scoreFactor);
  const rate = (offset: number, min: number, max: number) => min + ((h >> offset) % Math.round((max - min) * 1000)) / 1000;
  const likes = Math.round(views * rate(2, 0.022, 0.058));
  const saves = Math.round(views * (content.channel === "instagram" ? rate(5, 0.018, 0.05) : rate(5, 0.004, 0.018)));
  const comments = Math.round(views * rate(7, 0.004, 0.016));
  const shares = Math.round(views * (content.channel === "threads" || content.channel === "instagram" ? rate(9, 0.006, 0.02) : rate(9, 0.002, 0.008)));
  const clicks = Math.round(
    views *
      (content.channel === "naver-blog" || content.channel === "google-seo"
        ? rate(11, 0.035, 0.075)
        : content.channel === "naver-cafe"
          ? rate(11, 0.015, 0.04)
          : rate(11, 0.006, 0.02)),
  );
  const conversions = Math.round(clicks * rate(13, 0.02, 0.07));
  const rank =
    content.channel === "naver-blog"
      ? (h % 11) + 1
      : content.channel === "google-seo"
        ? (h % 18) + 1
        : null;
  return { views, likes, saves, comments, shares, clicks, conversions, rank };
}

export function recordSimulatedMetric(content: ContentItem, publicationId: string): void {
  const m = simulateMetricsForContent(content);
  insertMetric({
    publicationId,
    contentId: content.id,
    channel: content.channel,
    views: m.views,
    likes: m.likes,
    saves: m.saves,
    comments: m.comments,
    shares: m.shares,
    clicks: m.clicks,
    conversions: m.conversions,
    rank: m.rank,
    simulated: 1,
  });
}

export interface PublishOutcome {
  ok: boolean;
  mode: Publication["mode"];
  content: ContentItem;
  publication: Publication;
  error?: string;
}

function adapterConfigReady(channel: ChannelId, account: ReturnType<typeof getAccount>): boolean {
  if (!account) return false;
  const c = account.config || {};
  if (channel === "instagram") return Boolean(c.ig_user_id && c.access_token);
  if (channel === "threads") return Boolean(c.threads_user_id && c.access_token);
  if (channel === "naver-blog") return Boolean(c.blog_id);
  if (channel === "naver-cafe") return Boolean(c.cafe_id && c.menu_id && c.menu_name);
  return false;
}

export async function publishContent(
  contentId: string,
  opts: { mode?: "auto" | "preview" | "real"; scheduledAt?: string } = {},
): Promise<PublishOutcome> {
  const content = getContent(contentId);
  if (!content) throw new Error("콘텐츠를 찾을 수 없습니다.");
  const asset = getAsset(content.assetId);
  if (!asset) throw new Error("상품을 찾을 수 없습니다.");

  const autoMode = getSetting("auto_mode", "preview");
  const requested = opts.mode ?? "auto";
  const wantReal = requested === "real" || (requested === "auto" && autoMode === "real");
  const account = getAccount(content.clientId, content.channel);
  const publicBaseUrl = getSetting("public_base_url", process.env.PUBLIC_BASE_URL || "");

  let mode: Publication["mode"] = "preview";
  let externalUrl: string | undefined;
  let externalId: string | undefined;

  if (wantReal && adapterConfigReady(content.channel, account)) {
    let result: { ok: boolean; externalUrl?: string; externalId?: string; error?: string };
    if (content.channel === "instagram") {
      mode = "api";
      result = await publishInstagram(content, account!, publicBaseUrl);
    } else if (content.channel === "threads") {
      mode = "api";
      result = await publishThreads(content, account!, publicBaseUrl);
    } else if (content.channel === "naver-blog") {
      mode = "browser";
      result = await publishNaverBlog(content, account!, asset);
    } else {
      mode = "browser";
      result = await publishNaverCafe(content, account!, asset);
    }

    if (result.ok) {
      externalUrl = result.externalUrl;
      externalId = result.externalId;
      const now = nowIso();
      const publication = insertPublication({
        contentId: content.id,
        clientId: content.clientId,
        channel: content.channel,
        mode,
        status: "published",
        externalUrl,
        externalId,
        publishedAt: now,
        scheduledAt: opts.scheduledAt ?? null,
      });
      const updated = updateContent(content.id, { status: "published", publishedAt: now })!;
      addActivity(
        content.clientId,
        "published",
        `${channelName(content.channel)} 실제 발행 완료 — ${content.title.slice(0, 38)}`,
        { contentId: content.id, publicationId: publication.id, mode },
      );
      return { ok: true, mode, content: updated, publication };
    }

    const failed = insertPublication({
      contentId: content.id,
      clientId: content.clientId,
      channel: content.channel,
      mode,
      status: "failed",
      error: result.error || "알 수 없는 오류",
      scheduledAt: opts.scheduledAt ?? null,
    });
    addActivity(
      content.clientId,
      "failed",
      `${channelName(content.channel)} 실제 발행 실패 — ${(result.error || "").slice(0, 80)}`,
      { contentId: content.id, publicationId: failed.id },
    );
    return { ok: false, mode, content, publication: failed, error: result.error };
  }

  // 미리보기 발행 (계정 미연결 또는 미리보기 모드)
  const existing = listPublications({ contentId: content.id }).find((p) => p.status === "published" && p.mode === "preview");
  if (existing) {
    return { ok: true, mode: "preview", content, publication: existing };
  }
  const now = nowIso();
  const publication = insertPublication({
    contentId: content.id,
    clientId: content.clientId,
    channel: content.channel,
    mode: "preview",
    status: "published",
    externalUrl: `/p/${content.id}`,
    publishedAt: now,
    scheduledAt: opts.scheduledAt ?? null,
  });
  const updated = updateContent(content.id, { status: "published", publishedAt: now })!;
  recordSimulatedMetric(updated, publication.id);
  addActivity(
    content.clientId,
    "published",
    `${channelName(content.channel)} 미리보기 발행 — ${content.title.slice(0, 38)}`,
    { contentId: content.id, publicationId: publication.id, mode: "preview" },
  );
  return { ok: true, mode: "preview", content: updated, publication };
}

/** 데모·미리보기 발행의 시뮬레이션 지표를 한 단계 성장시킨다 (성과 분석 데모용). */
export function refreshSimulatedMetrics(clientId: string): number {
  const latest = listLatestMetrics(clientId);
  let count = 0;
  for (const m of latest) {
    if (!m.simulated) continue;
    const content = getContent(m.contentId);
    if (!content) continue;
    const h = hashStr(m.id + Date.now().toString());
    const growth = 1.12 + (h % 18) / 100;
    insertMetric({
      publicationId: m.publicationId,
      contentId: m.contentId,
      channel: m.channel,
      views: Math.round(m.views * growth),
      likes: Math.round(m.likes * growth * 1.02),
      saves: Math.round(m.saves * growth * 1.03),
      comments: Math.round(m.comments * growth),
      shares: Math.round(m.shares * growth * 1.02),
      clicks: Math.round(m.clicks * growth * 1.01),
      conversions: Math.round(m.conversions * growth),
      rank: m.rank != null ? Math.max(1, m.rank - (h % 2)) : null,
      simulated: 1,
    });
    count++;
  }
  return count;
}

export function retryPublication(publicationId: string): Promise<PublishOutcome> {
  const { getPublication } = require("./store") as typeof import("./store");
  const pub = getPublication(publicationId);
  if (!pub) throw new Error("발행 기록을 찾을 수 없습니다.");
  updatePublication(publicationId, { status: "failed", error: null });
  return publishContent(pub.contentId, { mode: pub.mode === "preview" ? "preview" : "real" });
}
