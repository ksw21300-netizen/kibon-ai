export type ChannelId =
  | "naver-blog"
  | "naver-cafe"
  | "instagram"
  | "threads"
  | "youtube"
  | "google-seo";

export type KeywordIntent = "informational" | "commercial" | "local" | "transactional";

export interface KeywordItem {
  keyword: string;
  intent: KeywordIntent;
  volume: number;
  difficulty: number;
}

export interface Client {
  id: string;
  name: string;
  industry: string;
  region: string;
  website: string;
  description: string;
  brandTone: string;
  targetAudience: string;
  createdAt: string;
}

export interface Asset {
  id: string;
  clientId: string;
  type: string;
  name: string;
  price: string;
  category: string;
  description: string;
  ingredients: string;
  usps: string[];
  facts: string[];
  keywords: string[];
  forbidden: string[];
  target: string;
  proof: string[];
  links: string[];
  images: string[];
  createdAt: string;
}

export interface Campaign {
  id: string;
  clientId: string;
  assetId: string;
  title: string;
  objective: "awareness" | "leads" | "sales" | "reviews";
  status: "active" | "paused" | "done";
  keywords: KeywordItem[];
  channels: ChannelId[];
  dailyTarget: number;
  startDate: string;
  createdAt: string;
}

export interface PlanItem {
  id: string;
  campaignId: string;
  day: string;
  channel: ChannelId;
  format: string;
  angle: string;
  keyword: string;
  status: "planned" | "generated" | "skipped";
  createdAt: string;
}

export type ContentStatus =
  | "draft"
  | "review"
  | "needs_approval"
  | "approved"
  | "published"
  | "failed";

export interface SlideSpec {
  badge?: string;
  headline: string;
  sub?: string;
}

export interface SeoMeta {
  metaTitle: string;
  metaDescription: string;
  slug: string;
  jsonLd: Record<string, unknown>;
  internalLinks: string[];
}

export interface ContentMeta {
  angle?: string;
  keyword?: string;
  disclosure?: string;
  slides?: SlideSpec[];
  thumbnailText?: string;
  description?: string;
  tags?: string[];
  chapters?: { time: string; title: string }[];
  script?: { time: string; line: string }[];
  pinnedComment?: string;
  seo?: SeoMeta;
  titleVariants?: string[];
  [key: string]: unknown;
}

export interface ReviewFinding {
  type: "fact" | "compliance" | "channel" | "quality";
  result: "pass" | "warn" | "fail";
  message: string;
}

export interface ContentItem {
  id: string;
  campaignId: string;
  planId: string | null;
  clientId: string;
  assetId: string;
  channel: ChannelId;
  format: string;
  title: string;
  body: string;
  hashtags: string[];
  meta: ContentMeta;
  images: string[];
  status: ContentStatus;
  variant: string;
  score: number;
  review: ReviewFinding[];
  aiModel: string;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Publication {
  id: string;
  contentId: string;
  clientId: string;
  channel: ChannelId;
  mode: "preview" | "api" | "browser" | "manual";
  status: "scheduled" | "publishing" | "published" | "failed";
  externalUrl: string | null;
  externalId: string | null;
  error: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string;
}

export interface MetricSnapshot {
  id: string;
  publicationId: string;
  contentId: string;
  channel: ChannelId;
  views: number;
  likes: number;
  saves: number;
  comments: number;
  shares: number;
  clicks: number;
  conversions: number;
  rank: number | null;
  simulated: number;
  capturedAt: string;
}

export interface ChannelAccount {
  id: string;
  clientId: string;
  channel: ChannelId;
  handle: string;
  status: "connected" | "demo" | "needs_login" | "error";
  config: Record<string, string>;
  updatedAt: string;
}

export interface Activity {
  id: string;
  clientId: string;
  type: string;
  message: string;
  createdAt: string;
}
