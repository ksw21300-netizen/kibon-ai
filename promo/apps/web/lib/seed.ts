import { getDb } from "./db";
import {
  createAsset,
  createCampaign,
  createClient,
  getSetting,
  setSettings,
  upsertAccount,
} from "./store";
import { clusterKeywords, buildInitialPlan } from "./planner";
import { generateContent } from "./pipeline";
import { publishContent } from "./publisher";
import { PRIMARY_CHANNELS } from "./channels";
import { kstDateAdd } from "./utils";
import type { ChannelId } from "./types";

function isoDaysAgo(days: number, hourKst: number): string {
  const date = kstDateAdd(-days);
  return new Date(`${date}T${String(hourKst).padStart(2, "0")}:00:00+09:00`).toISOString();
}

function backdate(contentId: string, publicationId: string, iso: string) {
  const db = getDb();
  db.prepare("UPDATE publications SET published_at = ?, created_at = ? WHERE id = ?").run(iso, iso, publicationId);
  db.prepare("UPDATE contents SET published_at = ?, created_at = ? WHERE id = ?").run(iso, iso, contentId);
  db.prepare("UPDATE metrics SET captured_at = ? WHERE publication_id = ?").run(iso, publicationId);
}

export async function seedIfNeeded(): Promise<void> {
  if (getSetting("seeded_v1")) return;

  const client = createClient({
    name: "청귤하루",
    industry: "식품 · 수제청",
    region: "제주",
    website: "https://cheonggyul-haru.example",
    description: "제주 청귤을 통째로 저온 숙성해 만드는 수제청 브랜드",
    brandTone:
      "다정하고 따뜻한 제주 할머니의 레시피 이야기. 과장 없이 담백하게, 일상의 한 잔을 제안하는 톤. 문장은 짧고 구체적으로.",
    targetAudience:
      "아이 간식 음료를 찾는 학부모, 홈카페를 즐기는 2030, 제주 특산품 선물을 찾는 분",
  });

  const asset = createAsset({
    clientId: client.id,
    type: "product",
    name: "제주 청귤 수제청 500g",
    price: "19,900원",
    category: "수제청/홈카페 음료",
    description:
      "제주에서 갓 수확한 청귤을 통째로 저온 숙성해 만든 수제청입니다. 설탕 대신 유기농 원당을 사용하고 방부제·색소·향료를 넣지 않았습니다. 물에 타면 상큼한 에이드, 탄산수에 넣으면 스파클링, 우유에 타면 청귤 라떼가 됩니다.",
    ingredients: "제주산 청귤 55%, 유기농 원당 45%",
    usps: [
      "제주산 청귤을 통째로 저온 숙성",
      "방부제·색소·향료 무첨가",
      "물 1 : 청 1 비율로 30초 만에 카페 음료 완성",
      "유기농 원당 사용, 인공 감미료 없음",
    ],
    facts: [
      "내용량 500g",
      "가격 19,900원",
      "제주산 청귤 55% 함유",
      "500g으로 약 16잔 분량",
      "냉장 보관 권장, 개봉 후 30일 이내 섭취",
      "1회 권장량 2큰술(30g)",
      "음료 1잔 기준 수제청 1큰술 사용",
      "카페인 0mg",
    ],
    keywords: ["제주 청귤 수제청", "청귤청", "수제청 추천", "홈카페 음료", "제주 특산품 선물"],
    forbidden: ["최고", "완치", "만병통치", "다이어트 보장"],
    target:
      "아이 간식 음료를 찾는 학부모, 홈카페를 즐기는 2030, 제주 특산품 선물을 찾는 분",
    proof: [
      "청귤하루 누적 판매 12,000병 돌파",
      "네이버 스토어 재구매율 38%",
      "고객 후기 평점 4.8 / 5.0 (리뷰 1,240개)",
      "후기: \"아이들이랑 물에 타 먹는데 향이 정말 좋아요. 시럽처럼 달지 않아서 매일 아침 한 잔씩 먹고 있습니다.\"",
    ],
    links: ["https://cheonggyul-haru.example/products/cheonggyul-500"],
    images: ["/samples/photo-1.png", "/samples/photo-2.png", "/samples/photo-3.png", "/samples/photo-4.png"],
  });

  const keywords = clusterKeywords(asset, client.region);
  const campaign = createCampaign({
    clientId: client.id,
    assetId: asset.id,
    title: "청귤하루 여름 런칭 캠페인",
    objective: "sales",
    status: "active",
    keywords,
    channels: PRIMARY_CHANNELS,
    dailyTarget: 3,
    startDate: kstDateAdd(-1),
  });

  buildInitialPlan(campaign, asset);

  const demoHandles: Record<string, string> = {
    "naver-blog": "cheonggyul_haru",
    "naver-cafe": "제주 청귤하루 카페",
    instagram: "@cheonggyul_haru",
    threads: "@cheonggyul_haru",
    youtube: "@cheonggyul_haru",
    "google-seo": "cheonggyul-haru.com",
  };
  for (const ch of PRIMARY_CHANNELS) {
    upsertAccount(client.id, ch, { handle: demoHandles[ch] ?? "", status: "demo", config: {} });
  }

  setSettings({
    auto_enabled: "true",
    auto_mode: "preview",
    auto_use_ai: "true",
    auto_daily_target: "3",
    public_base_url: process.env.PUBLIC_BASE_URL || "",
  });

  const seedContents: {
    channel: ChannelId;
    angle: string;
    keyword: string;
    variant: "A" | "B";
    publish: boolean;
    autoApprove: boolean;
    daysAgo: number;
    hour: number;
  }[] = [
    { channel: "naver-blog", angle: "후기형", keyword: "제주 청귤 수제청", variant: "A", publish: true, autoApprove: true, daysAgo: 1, hour: 10 },
    { channel: "instagram", angle: "후기형", keyword: "제주 청귤 수제청", variant: "B", publish: true, autoApprove: true, daysAgo: 1, hour: 19 },
    { channel: "google-seo", angle: "꿀팁형", keyword: "수제청 추천", variant: "A", publish: true, autoApprove: true, daysAgo: 2, hour: 14 },
    { channel: "naver-cafe", angle: "로컬형", keyword: "제주 청귤 수제청", variant: "B", publish: false, autoApprove: false, daysAgo: 1, hour: 9 },
    { channel: "threads", angle: "꿀팁형", keyword: "홈카페 음료", variant: "A", publish: false, autoApprove: false, daysAgo: 1, hour: 16 },
    { channel: "youtube", angle: "후기형", keyword: "청귤청", variant: "A", publish: false, autoApprove: true, daysAgo: 1, hour: 11 },
  ];

  for (const s of seedContents) {
    const createdAt = isoDaysAgo(s.daysAgo, s.hour);
    const content = await generateContent({
      campaignId: campaign.id,
      assetId: asset.id,
      channel: s.channel,
      angle: s.angle,
      keyword: s.keyword,
      variant: s.variant,
      useAi: false,
      autoApprove: s.autoApprove,
      createdAt,
    });
    if (s.publish) {
      const outcome = await publishContent(content.id, { mode: "preview" });
      if (outcome.publication) {
        backdate(content.id, outcome.publication.id, createdAt);
      }
    }
  }

  setSettings({ seeded_v1: "1" });
}
