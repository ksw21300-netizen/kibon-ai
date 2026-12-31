/**
 * Kibon Promo — 도메인 타입 (스켈레톤)
 * 실제 구현 시 zod 스키마로 확장하고, DB 타입은 packages/db 에서 파생한다.
 */

export type WorkspacePlan = "free" | "starter" | "agency" | "enterprise";
export type MemberRole = "owner" | "manager" | "writer" | "client_viewer";

export interface Workspace {
  id: string;
  name: string;
  plan: WorkspacePlan;
  createdAt: string;
}

export interface Client {
  id: string;
  workspaceId: string;
  name: string;
  industry?: string;
  region?: string;
  website?: string;
  description?: string;
}

export interface BrandVoice {
  id: string;
  clientId: string;
  tone: string;
  persona?: string;
  avoidWords: string[];
  sampleTexts: string[];
  ctaStyle?: string;
}

export type AssetType = "product" | "service" | "place" | "person";

export interface Asset {
  id: string;
  clientId: string;
  type: AssetType;
  name: string;
  price?: string;
  description?: string;
  links: string[];
  status: "draft" | "ready" | "archived";
}

export interface AssetFile {
  id: string;
  assetId: string;
  kind: "image" | "video" | "document";
  storageKey: string;
  mime: string;
  width?: number;
  height?: number;
  caption?: string;
  tags: string[];
}

/** AI 생성의 유일한 사실 근거. 수정 시 새 버전. */
export interface ContentDNA {
  id: string;
  assetId: string;
  version: number;
  facts: string[];
  usps: string[];
  keywords: string[];
  forbiddenClaims: string[];
  targetAudience?: string;
  proofPoints: string[];
  rawSummary?: string;
}

export type KeywordIntent = "informational" | "commercial" | "local" | "transactional";

export interface Keyword {
  id: string;
  clientId: string;
  keyword: string;
  cluster?: string;
  intent: KeywordIntent;
  source: "naver" | "google" | "manual" | "ai";
  volume?: number;
  difficulty?: number;
}

export type CampaignObjective = "awareness" | "leads" | "sales" | "reviews";

export interface Campaign {
  id: string;
  clientId: string;
  title: string;
  objective: CampaignObjective;
  startAt?: string;
  endAt?: string;
  budget?: number;
  status: "planning" | "active" | "done" | "archived";
}

export interface PlanItem {
  id: string;
  campaignId: string;
  day?: string;
  channel: string;
  format: string;
  angle?: string;
  targetKeywordId?: string;
  intent?: KeywordIntent;
  cta?: string;
  status: "planned" | "generating" | "generated" | "skipped";
}

export type ContentStatus =
  | "draft"
  | "ai_review"
  | "needs_approval"
  | "approved"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "archived";

export interface ContentItem {
  id: string;
  planItemId: string;
  assetId: string;
  dnaVersion: number;
  channel: string;
  format: string;
  title?: string;
  body: string;
  hashtags: string[];
  meta: Record<string, unknown>;
  mediaRefs: string[];
  variantGroup?: string;
  promptVersion?: string;
  status: ContentStatus;
  score?: number;
}

export interface ReviewFinding {
  type: "fact" | "compliance" | "channel" | "quality" | "comment";
  result: "pass" | "warn" | "fail";
  message: string;
  excerpt?: string;
}

export interface ReviewEvent {
  id: string;
  contentItemId: string;
  actor: "ai" | "user";
  findings?: ReviewFinding[];
  comment?: string;
  createdAt: string;
}

export interface ChannelAccount {
  id: string;
  clientId: string;
  channel: string;
  handle?: string;
  status: "connected" | "needs_login" | "error" | "disconnected";
  lastCheckedAt?: string;
}

export interface Publication {
  id: string;
  contentItemId: string;
  channelAccountId: string;
  scheduledAt?: string;
  publishedAt?: string;
  externalId?: string;
  externalUrl?: string;
  status: "scheduled" | "publishing" | "published" | "failed" | "canceled";
  error?: string;
}

export interface MetricSnapshot {
  id: string;
  publicationId: string;
  capturedAt: string;
  views?: number;
  impressions?: number;
  likes?: number;
  saves?: number;
  shares?: number;
  comments?: number;
  clicks?: number;
  conversions?: number;
  watchTimeSec?: number;
  rank?: number;
}
