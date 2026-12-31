import type { Asset, Campaign, ChannelId, Client, KeywordItem, PlanItem } from "./types";
import { ANGLES } from "./generator";
import { createPlan, listPlans } from "./store";
import { hashStr, kstDateAdd } from "./utils";

const INTENT_RULES: { intent: KeywordItem["intent"]; suffixes: string[] }[] = [
  { intent: "informational", suffixes: ["후기", "효능", "먹는법", "보관법", "활용법", "차이"] },
  { intent: "commercial", suffixes: ["추천", "가격", "비교", "순위", "선물", "브랜드"] },
  { intent: "local", suffixes: ["맛집", "카페", "선물", "특산품", "구매"] },
  { intent: "transactional", suffixes: ["구매", "할인", "주문", "배송", "세일"] },
];

export function clusterKeywords(asset: Asset, region = ""): KeywordItem[] {
  const seeds = (asset.keywords.length ? asset.keywords : [asset.name]).map((k) => k.trim()).filter(Boolean);
  const out: KeywordItem[] = [];
  const seen = new Set<string>();
  const add = (keyword: string, intent: KeywordItem["intent"], seed: string) => {
    const k = keyword.replace(/\s+/g, " ").trim();
    if (!k || seen.has(k)) return;
    seen.add(k);
    const h = hashStr(k + seed);
    const base = intent === "informational" ? 480 : intent === "commercial" ? 320 : intent === "local" ? 140 : 180;
    out.push({
      keyword: k,
      intent,
      volume: base + (h % 900),
      difficulty: 18 + (h % 55),
    });
  };

  for (const seed of seeds.slice(0, 3)) {
    const short = seed.replace(/\s*(추천|후기|가격)$/g, "").trim();
    add(short, "commercial", seed);
    for (const rule of INTENT_RULES) {
      for (const suf of rule.suffixes.slice(0, rule.intent === "local" ? 3 : 4)) {
        if (rule.intent === "local") {
          const r = region || "제주";
          add(`${r} ${short.replace(new RegExp("^" + r + "\\s*"), "")} ${suf}`, "local", seed);
        } else {
          add(`${short} ${suf}`, rule.intent, seed);
        }
      }
    }
  }
  return out.slice(0, 28);
}

export function keywordForChannel(keywords: KeywordItem[], channel: ChannelId, offset = 0): string {
  const preferred: Record<ChannelId, KeywordItem["intent"][]> = {
    "naver-blog": ["informational", "commercial"],
    "naver-cafe": ["local", "informational"],
    instagram: ["commercial", "informational"],
    threads: ["commercial", "informational"],
    youtube: ["informational", "commercial"],
    "google-seo": ["informational", "commercial"],
  };
  const list = keywords.filter((k) => preferred[channel].includes(k.intent));
  const pool = list.length ? list : keywords;
  if (!pool.length) return "";
  return pool[offset % pool.length].keyword;
}

const PLAN_TEMPLATE: { dayOffset: number; channel: ChannelId }[] = [
  { dayOffset: 0, channel: "naver-blog" },
  { dayOffset: 0, channel: "instagram" },
  { dayOffset: 0, channel: "threads" },
  { dayOffset: 1, channel: "naver-cafe" },
  { dayOffset: 1, channel: "google-seo" },
  { dayOffset: 1, channel: "threads" },
  { dayOffset: 2, channel: "naver-blog" },
  { dayOffset: 2, channel: "instagram" },
  { dayOffset: 3, channel: "naver-cafe" },
  { dayOffset: 3, channel: "youtube" },
  { dayOffset: 4, channel: "naver-blog" },
  { dayOffset: 4, channel: "instagram" },
  { dayOffset: 4, channel: "google-seo" },
];

export function buildInitialPlan(campaign: Campaign, asset: Asset): PlanItem[] {
  const channels = campaign.channels.length ? campaign.channels : (["naver-blog", "instagram", "threads"] as ChannelId[]);
  const created: PlanItem[] = [];
  let idx = 0;
  for (const tpl of PLAN_TEMPLATE) {
    if (!channels.includes(tpl.channel)) continue;
    const angle = ANGLES[idx % ANGLES.length];
    const keyword = keywordForChannel(campaign.keywords, tpl.channel, idx) || asset.keywords[0] || asset.name;
    created.push(
      createPlan({
        campaignId: campaign.id,
        day: kstDateAdd(tpl.dayOffset),
        channel: tpl.channel,
        format: tpl.channel,
        angle,
        keyword,
      }),
    );
    idx++;
  }
  // 채널이 일부만 선택된 경우에도 최소 6개 플랜이 생기도록
  if (created.length < 6) {
    for (let i = created.length; i < 8; i++) {
      const channel = channels[i % channels.length];
      created.push(
        createPlan({
          campaignId: campaign.id,
          day: kstDateAdd(Math.floor(i / channels.length)),
          channel,
          format: channel,
          angle: ANGLES[i % ANGLES.length],
          keyword: keywordForChannel(campaign.keywords, channel, i) || asset.keywords[0] || asset.name,
        }),
      );
    }
  }
  return created;
}

/** 자동 운영: 오늘의 예정 플랜이 없으면 새 플랜을 만들어 계속 이어간다. */
export function createNextPlan(campaign: Campaign, asset: Asset, forDay: string, seq: number): PlanItem {
  const channels = campaign.channels.length ? campaign.channels : (["naver-blog", "instagram", "threads"] as ChannelId[]);
  const channel = channels[seq % channels.length];
  const angle = ANGLES[(seq + hashStr(campaign.id)) % ANGLES.length];
  const keyword = keywordForChannel(campaign.keywords, channel, seq) || asset.keywords[0] || asset.name;
  return createPlan({
    campaignId: campaign.id,
    day: forDay,
    channel,
    format: channel,
    angle,
    keyword,
  });
}

export function nextDuePlan(campaignId: string, today: string): PlanItem | null {
  const plans = listPlans(campaignId).filter((p) => p.status === "planned" && p.day <= today);
  return plans[0] ?? null;
}

export function planSummary(plans: PlanItem[]): { total: number; planned: number; generated: number } {
  return {
    total: plans.length,
    planned: plans.filter((p) => p.status === "planned").length,
    generated: plans.filter((p) => p.status === "generated").length,
  };
}

export function campaignGoalLabel(objective: string): string {
  return (
    {
      awareness: "인지도 확산",
      leads: "문의·예약 유도",
      sales: "판매·구매 유도",
      reviews: "리뷰·후기 확보",
    }[objective] ?? objective
  );
}

export function clientDefaults(client: Client, asset: Asset): { campaignTitle: string } {
  return { campaignTitle: `${client.name} · ${asset.name} 런칭 캠페인` };
}
