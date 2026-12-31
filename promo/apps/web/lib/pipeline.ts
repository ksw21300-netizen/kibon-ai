import {
  addActivity,
  createCampaign,
  getAsset,
  getCampaign,
  getClient,
  getContent,
  getPlan,
  insertContent,
  listCampaigns,
  updateContent,
  updatePlan,
} from "./store";
import { generateDraft } from "./generator";
import { autoFixContent, reviewContent } from "./review";
import { generateImagesForContent } from "./images";
import { clusterKeywords } from "./planner";
import { channelName } from "./channels";
import { newId } from "./utils";
import type { Campaign, ChannelId, ContentItem, ContentMeta } from "./types";

export interface GenerateContentInput {
  campaignId?: string;
  planId?: string;
  assetId?: string;
  channel?: ChannelId;
  keyword?: string;
  angle?: string;
  variant?: "A" | "B";
  useAi?: boolean;
  autoApprove?: boolean;
  createdAt?: string;
  skipImages?: boolean;
}

export async function generateContent(input: GenerateContentInput): Promise<ContentItem> {
  let campaign: Campaign | null = null;
  let assetId = input.assetId ?? "";
  let channel: ChannelId | undefined = input.channel;
  let keyword = input.keyword;
  let angle = input.angle;
  let planId: string | null = null;

  if (input.planId) {
    const plan = getPlan(input.planId);
    if (!plan) throw new Error("플랜을 찾을 수 없습니다.");
    campaign = getCampaign(plan.campaignId);
    if (!campaign) throw new Error("캠페인을 찾을 수 없습니다.");
    assetId = campaign.assetId;
    channel = plan.channel;
    keyword = plan.keyword;
    angle = plan.angle;
    planId = plan.id;
  } else if (input.campaignId) {
    campaign = getCampaign(input.campaignId);
    if (!campaign) throw new Error("캠페인을 찾을 수 없습니다.");
    assetId = campaign.assetId;
  }

  if (!assetId || !channel) throw new Error("상품과 채널을 지정해주세요.");
  const asset = getAsset(assetId);
  if (!asset) throw new Error("상품을 찾을 수 없습니다.");
  const client = getClient(asset.clientId);
  if (!client) throw new Error("고객사를 찾을 수 없습니다.");

  if (!campaign) {
    const existing = listCampaigns(client.id).find((c) => c.assetId === asset.id && c.status === "active");
    campaign = existing ?? createCampaign({
      clientId: client.id,
      assetId: asset.id,
      title: `${asset.name} 상시 홍보`,
      objective: "awareness",
      channels: [channel],
      keywords: clusterKeywords(asset, client.region),
      dailyTarget: 1,
    });
  }

  const variant: "A" | "B" = input.variant === "B" ? "B" : "A";
  const draft = await generateDraft(
    {
      asset,
      client,
      campaign,
      channel,
      angle: angle || "후기형",
      keyword: keyword || asset.keywords[0] || asset.name,
      variant,
    },
    { useAi: input.useAi !== false },
  );

  const id = newId("cnt");
  const meta: ContentMeta = { ...draft.meta, keyword: keyword || draft.meta.keyword || asset.keywords[0] };

  let images: string[] = [];
  if (!input.skipImages) {
    try {
      images = await generateImagesForContent({ id, channel, title: draft.title, meta }, asset);
    } catch (err) {
      console.error("image generation failed", err);
    }
  }

  let target = { channel, title: draft.title, body: draft.body, hashtags: draft.hashtags, images, meta };
  let review = reviewContent(target, asset);
  if (review.findings.some((f) => f.result === "fail")) {
    target = autoFixContent(target, asset);
    review = reviewContent(target, asset);
  }

  const status =
    input.autoApprove && review.passed && review.score >= 80 ? "approved" : "needs_approval";

  const content = insertContent({
    id,
    campaignId: campaign.id,
    planId,
    clientId: client.id,
    assetId: asset.id,
    channel,
    format: draft.format,
    title: target.title,
    body: target.body,
    hashtags: target.hashtags,
    meta: target.meta,
    images: target.images,
    status,
    variant,
    score: review.score,
    review: review.findings,
    aiModel: draft.aiModel,
    createdAt: input.createdAt,
  });

  if (planId) updatePlan(planId, { status: "generated" });
  addActivity(
    client.id,
    "generated",
    `${channelName(channel)} 콘텐츠 생성 — ${target.title.slice(0, 42)}`,
    { contentId: id, score: review.score, status },
  );
  return content;
}

export async function regenerateContent(contentId: string, opts: { useAi?: boolean } = {}): Promise<ContentItem> {
  const existing = getContent(contentId);
  if (!existing) throw new Error("콘텐츠를 찾을 수 없습니다.");
  const asset = getAsset(existing.assetId);
  if (!asset) throw new Error("상품을 찾을 수 없습니다.");
  const client = getClient(existing.clientId);
  if (!client) throw new Error("고객사를 찾을 수 없습니다.");
  const campaign = getCampaign(existing.campaignId);
  const nextVariant: "A" | "B" = existing.variant === "A" ? "B" : "A";

  const draft = await generateDraft(
    {
      asset,
      client,
      campaign,
      channel: existing.channel,
      angle: (existing.meta.angle as string) || "후기형",
      keyword: (existing.meta.keyword as string) || asset.keywords[0],
      variant: nextVariant,
    },
    { useAi: opts.useAi !== false },
  );

  const meta: ContentMeta = { ...existing.meta, ...draft.meta, keyword: draft.meta.keyword || existing.meta.keyword };
  let images: string[] = [];
  try {
    images = await generateImagesForContent(
      { id: existing.id, channel: existing.channel, title: draft.title, meta },
      asset,
    );
  } catch (err) {
    console.error("image generation failed", err);
  }

  let target = {
    channel: existing.channel,
    title: draft.title,
    body: draft.body,
    hashtags: draft.hashtags,
    images,
    meta,
  };
  let review = reviewContent(target, asset);
  if (review.findings.some((f) => f.result === "fail")) {
    target = autoFixContent(target, asset);
    review = reviewContent(target, asset);
  }

  const updated = updateContent(existing.id, {
    title: target.title,
    body: target.body,
    hashtags: target.hashtags,
    meta: target.meta,
    images: target.images,
    status: "needs_approval",
    variant: nextVariant,
    score: review.score,
    review: review.findings,
    aiModel: draft.aiModel,
  });
  addActivity(client.id, "generated", `변형 ${nextVariant} 재생성 — ${target.title.slice(0, 42)}`, {
    contentId: existing.id,
    score: review.score,
  });
  return updated!;
}

export async function ensureCampaignPlanKeywords(campaign: Campaign): Promise<void> {
  if (!campaign.keywords.length) {
    const asset = getAsset(campaign.assetId);
    const client = getClient(campaign.clientId);
    if (asset && client) {
      const { updateCampaign } = await import("./store");
      updateCampaign(campaign.id, { keywords: clusterKeywords(asset, client.region) });
    }
  }
}
