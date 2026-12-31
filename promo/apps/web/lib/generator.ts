import type { Asset, Campaign, ChannelId, Client, ContentMeta, SlideSpec } from "./types";
import { CHANNEL_SPECS } from "./channels";
import { callAiJson, currentAiModelLabel } from "./ai";

export interface GenInput {
  asset: Asset;
  client: Client;
  campaign?: Campaign | null;
  channel: ChannelId;
  format?: string;
  angle?: string;
  keyword?: string;
  variant?: "A" | "B";
}

export interface GeneratedDraft {
  title: string;
  body: string;
  hashtags: string[];
  meta: ContentMeta;
  format: string;
  aiModel: string;
}

export const ANGLES = ["후기형", "꿀팁형", "비교형", "Q&A형", "로컬형", "신제품 소식"];

function base(input: GenInput) {
  const a = input.asset;
  const brand = input.client.name;
  const keyword = (input.keyword || a.keywords[0] || a.name).trim();
  const angle = input.angle || "후기형";
  const variant = input.variant === "B" ? "B" : "A";
  const usp1 = a.usps[0] || a.description.slice(0, 30);
  const usp2 = a.usps[1] || a.description.slice(0, 40);
  const usp3 = a.usps[2] || a.description.slice(0, 50);
  const proof1 = a.proof[0] || "";
  const proof2 = a.proof[1] || "";
  const fact1 = a.facts[0] || "";
  const fact2 = a.facts[1] || "";
  const link = a.links[0] || "";
  const region = input.client.region || "제주";
  const cleanName = a.name.replace(/\s*\d+\s*(g|ml|L|kg|개|매)$/i, "").trim();
  const disclosure = "※ 본 콘텐츠는 브랜드로부터 제품을 제공받아 솔직하게 작성했습니다.";
  return {
    a,
    facts: a.facts,
    usps: a.usps,
    proofs: a.proof,
    brand,
    keyword,
    angle,
    variant,
    usp1,
    usp2,
    usp3,
    proof1,
    proof2,
    fact1,
    fact2,
    link,
    region,
    name: a.name,
    shortName: cleanName || a.name,
    price: a.price,
    category: a.category,
    target: a.target || input.client.targetAudience,
    description: a.description,
    ingredients: a.ingredients,
    disclosure,
  };
}

function hashtagsFor(input: GenInput, extra: string[] = []): string[] {
  const a = input.asset;
  const tags = new Set<string>();
  for (const k of a.keywords.slice(0, 3)) tags.add(k.replace(/\s+/g, ""));
  tags.add(input.client.name.replace(/\s+/g, ""));
  tags.add(a.category.split("/")[0]?.replace(/\s+/g, "") || "추천");
  if (input.client.region) tags.add(input.client.region.replace(/\s+/g, ""));
  for (const e of extra) tags.add(e.replace(/\s+/g, ""));
  tags.add("홈카페");
  tags.add("수제청");
  return Array.from(tags).filter(Boolean).slice(0, 8);
}

/* ============================== NAVER BLOG ============================== */

function blogTitle(c: ReturnType<typeof base>): string {
  const { keyword, name, region, angle, variant, shortName } = c;
  switch (angle) {
    case "꿀팁형":
      return variant === "A"
        ? `${keyword} 고르는 법 3가지 (+ ${shortName} 후기)`
        : `${keyword} 실패 안 하는 선택 기준, ${shortName}로 확인`;
    case "비교형":
      return variant === "A"
        ? `${keyword} 비교 | ${shortName}가 다른 이유 3가지`
        : `${keyword} 어디서 살까? ${shortName} 솔직 비교`;
    case "Q&A형":
      return variant === "A"
        ? `${keyword} 자주 묻는 질문 5가지 총정리`
        : `${keyword}, 이거 괜찮을까요? 질문 5가지 답변`;
    case "로컬형":
      return variant === "A"
        ? `${region} ${keyword} 추천 | ${shortName} 후기`
        : `${region}에서 찾는 ${keyword}, ${shortName} 직접 먹어봄`;
    case "신제품 소식":
      return variant === "A"
        ? `${name} 출시! ${keyword} 제대로 즐기는 방법`
        : `새로 나온 ${name}, ${keyword} 이렇게 즐겨보세요`;
    default:
      return variant === "A"
        ? `${keyword} 솔직 후기 | ${name} 직접 확인한 3가지`
        : `${name} 먹어봤어요, ${keyword} 고민된다면`;
  }
}

function buildNaverBlog(input: GenInput): GeneratedDraft {
  const c = base(input);
  const a = input.asset;
  const title = blogTitle(c);
  const usps = a.usps.length ? a.usps : [c.description];
  const facts = a.facts;
  const proofs = a.proof;
  const tagList = hashtagsFor(input, ["제주특산품", "수제청추천", "선물추천"]).slice(0, 8);

  const hook =
    c.angle === "비교형"
      ? `${c.keyword}를 검색하다 보면 비슷한 제품이 정말 많습니다. 그래서 오늘은 ${c.name}을 직접 확인하고, 무엇이 다른지 솔직하게 정리해봤습니다.`
      : c.angle === "꿀팁형"
        ? `${c.keyword}을 고를 때 가장 먼저 봐야 할 건 이름이 아니라 원재료와 제조 방식입니다. 오늘은 제가 직접 확인한 기준 3가지와 ${c.name} 후기를 함께 정리해볼게요.`
        : c.angle === "Q&A형"
          ? `${c.keyword}을 알아보면서 가장 많이 나오는 질문 5가지를 모았습니다. ${c.name}을 직접 사용해보며 느낀 점을 기준으로 하나씩 답해볼게요.`
          : c.variant === "B"
            ? `요즘 아침마다 ${c.shortName}를 꺼내 쓰고 있습니다. ${c.keyword}을 찾고 있었다면 이 글이 도움이 될 것 같아 직접 사용해본 내용을 솔직하게 적어봅니다.`
            : `${c.keyword}을 찾다가 ${c.name}을 알게 되었습니다. 이름만 보고 고르기엔 아쉬워서 원재료부터 맛, 활용법까지 직접 확인해봤어요.`;

  const body = [
    hook,
    "",
    "📷 사진 1 — " + c.name + " 대표 이미지",
    "",
    `■ ${c.name}, 어떤 제품인가요?`,
    `${c.description}`,
    c.ingredients ? `원재료는 ${c.ingredients}입니다.` : "",
    `가격은 ${c.price || "브랜드 문의"}, 카테고리는 ${c.category || "수제 식품"}입니다.`,
    "",
    `■ ${c.shortName}가 다른 이유 ${Math.min(usps.length, 3)}가지`,
    ...usps.slice(0, 4).map((u, i) => `${i + 1}. ${u}`),
    c.proof1 ? `\n${c.proof1}${c.proof2 ? `, ${c.proof2}` : ""}라는 기록도 이 제품을 믿을 수 있게 하는 부분입니다.` : "",
    "",
    "■ 직접 확인한 포인트",
    facts.length
      ? facts.slice(0, 6).map((f) => `- ${f}`).join("\n")
      : "- 원재료와 제조 방식을 꼼꼼히 확인했습니다.",
    "",
    `제가 특히 좋았던 건 ${c.usp1} 부분이었어요. ${c.usp2 ? `그리고 ${c.usp2}.` : ""} 단맛이 과하지 않아서 물에 타서도 부담이 없고, 탄산수나 우유에 넣어도 향이 살아 있습니다.`,
    "",
    "📷 사진 2 — 실제로 즐기는 모습",
    "",
    c.angle === "Q&A형" ? `■ 자주 묻는 질문 5가지` : `■ 자주 묻는 질문`,
    `Q1. ${c.keyword}은 어떻게 보관하나요?`,
    facts.find((f) => f.includes("보관")) ? "A1. 개봉 후에는 반드시 냉장 보관하고, 가급적 30일 안에 드시는 것이 좋습니다." : "A1. 직사광선을 피해 서늘한 곳에 두고, 개봉 후에는 냉장 보관을 권장합니다.",
    `Q2. 하루에 얼마나 먹으면 되나요?`,
    facts.find((f) => f.includes("권장") || f.includes("큰술")) ? `A2. ${facts.find((f) => f.includes("권장") || f.includes("큰술"))}` : "A2. 기호에 따라 1~2큰술을 물이나 음료에 타서 드시면 됩니다.",
    `Q3. 어떤 음료에 잘 어울리나요?`,
    "A3. 물, 탄산수, 우유, 요거트와 잘 어울립니다. 따뜻한 차로 즐겨도 향이 좋습니다.",
    `Q4. 선물용으로도 괜찮을까요?`,
    `A4. ${a.keywords.some((k) => k.includes("선물")) ? "네, 제주 특산품 느낌이 살아 있어 선물용으로도 많이 찾습니다." : "네, 포장이 깔끔해 부담 없이 선물하기 좋습니다."}`,
    `Q5. ${c.name}은 어디서 구매하나요?`,
    c.link ? `A5. 공식 링크(${c.link})에서 확인할 수 있습니다.` : "A5. 브랜드 공식 채널에서 확인할 수 있습니다.",
    "",
    "■ 이런 분께 추천합니다",
    `- ${c.target || "일상 속에서 새로운 맛을 찾는 분"}`,
    `- ${c.keyword}을 처음 알아보는 분`,
    "- 과하게 달지 않은 수제 음료를 찾는 분",
    "",
    "■ 이렇게 즐겨보세요 — 홈카페 레시피 3가지",
    "1. 청귤 에이드: 물 1컵에 수제청 1큰술을 넣고 잘 저어줍니다. 얼음을 넣으면 더 시원하게 즐길 수 있어요.",
    "2. 청귤 스파클링: 탄산수 1컵에 수제청 1큰술을 넣고 가볍게 섞어줍니다. 레몬 슬라이스를 곁들이면 향이 더 산뜻합니다.",
    "3. 청귤 라떼: 따뜻한 우유 1컵에 수제청 1큰술을 넣고 녹이듯 저어줍니다. 기호에 따라 계핏가루를 살짝 뿌려도 좋아요.",
    "",
    proofs.find((p) => p.length > 25 && !p.includes("돌파") && !p.includes("%") && !p.includes("평점")) ||
      `직접 사용해본 결과 ${c.usp1}는 점이 가장 만족스러웠습니다.`,
    "",
    "보관 팁: 직사광선을 피해 서늘한 곳에 두고, 개봉 후에는 반드시 냉장 보관하세요. 깨끗하고 마른 스푼으로 덜어내면 더 오래 신선하게 즐길 수 있습니다.",
    "",
    "■ 마무리하며",
    c.variant === "A"
      ? `오늘은 ${c.keyword}을 고민하는 분들을 위해 ${c.name}을 솔직하게 정리해봤습니다. 직접 확인한 원재료와 맛을 기준으로 판단해보세요. 도움이 되셨다면 공감과 댓글 남겨주세요!`
      : `결국 ${c.keyword}에서 중요한 건 내가 매일 부담 없이 즐길 수 있느냐였습니다. ${c.shortName}는 그 기준을 꽤 잘 채워주는 제품이었어요. 궁금한 점은 댓글로 남겨주세요.`,
    c.link ? `▶ 구매 및 자세히 보기: ${c.link}` : "",
    c.disclosure,
  ]
    .filter((line) => line !== undefined)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  return {
    title,
    body,
    hashtags: tagList,
    meta: { angle: c.angle, keyword: c.keyword, disclosure: c.disclosure, variants: [] },
    format: "blog",
    aiModel: "template",
  };
}

/* ============================== NAVER CAFE ============================== */

function buildNaverCafe(input: GenInput): GeneratedDraft {
  const c = base(input);
  const title =
    c.variant === "A"
      ? `${c.region} ${c.keyword} 드셔보셨나요?`
      : `${c.keyword} 찾는 분들께 소소한 후기`;
  const body = [
    `${c.region} 사시는 분들이나 ${c.keyword} 좋아하시는 분들께 소소한 후기 남겨봅니다 :)`,
    "",
    `최근에 ${c.name}을 접하게 됐는데, ${c.description} 요런 제품이에요.`,
    "",
    `제가 느낀 포인트는요.`,
    `1) ${c.usp1}`,
    `2) ${c.usp2}`,
    c.facts[0] ? `3) ${c.facts[0]}` : "3) 매일 부담 없이 즐기기 좋아요.",
    "",
    `직접 먹어보니 ${c.variant === "A" ? "단맛이 과하지 않고 향이 은은해서 좋았어요. 물에 타 마시면 진짜 과일청 느낌이 납니다." : "아침에 물에 한 스푼 타서 마시는데 하루 시작이 산뜻해요."}`,
    "",
    `${c.shortName}는 ${c.facts[0] ? c.facts[0] + "라서 " : ""}${c.facts.find((f) => f.includes("분량")) || "가족이 함께 즐기기 좋은 양"}이에요. 아이 간식 음료로도 부담이 없고, 어른들은 탄산수에 타서 저녁에 한 잔 즐기기 좋습니다.`,
    c.link ? `자세한 정보는 ${c.link} 에서 봤어요.` : "",
    c.disclosure,
    "",
    `혹시 ${c.keyword} 드셔보신 분 계시면 어떤 음료랑 잘 어울렸는지 댓글로 알려주세요!`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    title,
    body,
    hashtags: hashtagsFor(input, ["카페후기", c.region]).slice(0, 5),
    meta: { angle: c.angle, keyword: c.keyword, disclosure: c.disclosure },
    format: "cafe-post",
    aiModel: "template",
  };
}

/* ============================== INSTAGRAM ============================== */

function buildInstagram(input: GenInput): GeneratedDraft {
  const c = base(input);
  const hookA = `${c.keyword}, 이거 진짜 물만 타도 되나요? 🍊`;
  const hookB = `${c.region}에서 갓 담은 ${c.keyword}, 한 병 열어봤어요`;
  const title = c.variant === "A" ? hookA : hookB;
  const slides: SlideSpec[] = [
    {
      badge: c.brand,
      headline:
        c.variant === "A"
          ? `${c.region} 청귤,\n한 병에 담았어요`
          : `물 1 : 청 1,\n30초면 카페 완성`,
      sub: c.usp1,
    },
    {
      badge: "POINT 1",
      headline: c.usp2 || c.usp1,
      sub: c.facts[0] || c.description,
    },
    {
      badge: "POINT 2",
      headline: c.usp3 || "방부제·색소·향료 무첨가",
      sub: c.ingredients || c.description,
    },
    {
      badge: "HOW TO",
      headline: "물에 타고,\n탄산수에 넣고",
      sub: `${c.price || ""}${c.link ? ` · ${c.link}` : ""}`,
    },
  ];
  const body = [
    `${c.target || "홈카페를 즐기는 분들"}께 자신 있게 추천하는 ${c.name}!`,
    "",
    `✔ ${c.usp1}`,
    `✔ ${c.usp2}`,
    `✔ ${c.usp3}`,
    "",
    c.variant === "A"
      ? `한 스푼이면 충분해요. 물에 타면 은은한 감귤 향, 탄산수에 넣으면 상큼한 에이드가 됩니다.`
      : `아침엔 미지근한 물에, 점심엔 탄산수에, 저녁엔 요거트에. 한 병으로 여러 가지 음료를 즐길 수 있어요.`,
    "",
    `직접 만들어본 활용법: 물 1 : 청 1 에이드 / 탄산수 + 청 1큰술 스파클링 / 우유 + 청 1큰술 청귤 라떼.`,
    c.facts.find((f) => f.includes("분량")) ? `용량은 ${c.facts.find((f) => f.includes("분량"))}.` : c.facts[0] ? `용량은 ${c.facts[0].replace("내용량 ", "")}.` : "",
    "",
    c.price ? `가격 ${c.price}` : "",
    c.link ? `👉 자세히 보기: ${c.link}` : "👉 프로필 링크에서 확인하세요.",
    "",
    `저장해두고 ${c.keyword} 고민될 때 꺼내보세요 📌`,
    c.disclosure,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    title,
    body,
    hashtags: hashtagsFor(input, ["인스타카페", "카페스타그램", "홈카페추천"]).slice(0, 7),
    meta: { angle: c.angle, keyword: c.keyword, disclosure: c.disclosure, slides },
    format: "carousel",
    aiModel: "template",
  };
}

/* ============================== THREADS ============================== */

function buildThreads(input: GenInput): GeneratedDraft {
  const c = base(input);
  const title =
    c.variant === "A"
      ? `${c.keyword} 하나로 홈카페 3가지 음료 만드는 법 🍊`
      : `${c.region} 갓 수확한 청귤을 그대로 담았습니다`;
  const body = [
    `1. 물 1 : 청 1 → 30초 수제 에이드`,
    `2. 탄산수 + 청 1큰술 → 상큼한 스파클링`,
    `3. 우유 + 청 1큰술 → 청귤 라떼`,
    "",
    `${c.name}은 ${c.usp1}. ${c.facts[0] || ""}${c.facts[1] ? ` · ${c.facts[1]}` : ""}`,
    c.price ? `가격은 ${c.price}.` : "",
    "",
    c.variant === "A" ? "여러분은 어떤 음료로 즐겨보고 싶나요? 댓글로 알려주세요 👇" : "이번 주말 홈카페 메뉴로 어떠세요?",
    c.link ? `🔗 ${c.link}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    title,
    body,
    hashtags: hashtagsFor(input, ["홈카페", "제주청귤"]).slice(0, 2),
    meta: {
      angle: c.angle,
      keyword: c.keyword,
      disclosure: c.disclosure,
      slides: [{ badge: c.brand, headline: title, sub: c.usp1 }],
    },
    format: "thread",
    aiModel: "template",
  };
}

/* ============================== YOUTUBE ============================== */

function buildYoutube(input: GenInput): GeneratedDraft {
  const c = base(input);
  const titleVariants =
    c.variant === "A"
      ? [
          `${c.keyword} 30초 완성! ${c.shortName} 솔직 후기`,
          `물만 부어도 카페 음료? ${c.name} 직접 만들어봤습니다`,
          `${c.keyword} 고르기 전 꼭 보세요 | ${c.shortName} 리뷰`,
        ]
      : [
          `제주 청귤밭에서 온 ${c.shortName}, 이렇게 즐겨보세요`,
          `${c.keyword} 찾는다면? ${c.shortName} 3가지 활용법`,
          `홈카페 입문템? ${c.name} 솔직 리뷰`,
        ];
  const title = titleVariants[0];
  const thumbnailText = c.variant === "A" ? `${c.keyword}\n30초 완성` : `${c.shortName}\n솔직 리뷰`;
  const chapters = [
    { time: "00:00", title: "오프닝 · 오늘의 질문" },
    { time: "00:25", title: `${c.shortName} 소개` },
    { time: "01:10", title: "원재료와 특징 확인" },
    { time: "02:05", title: "3가지 음료 만들기" },
    { time: "03:20", title: "솔직한 맛 평가" },
    { time: "04:10", title: "추천 대상과 마무리" },
  ];
  const script = [
    { time: "00:00", line: `물만 부으면 30초 만에 카페 음료가 된다고요? 오늘은 ${c.keyword}로 유명한 ${c.name}을 직접 확인해봤습니다. 제가 직접 사서 며칠 동안 아침마다 먹어본 솔직한 후기를 지금부터 들려드릴게요.` },
    { time: "00:25", line: `이 제품은 ${c.description} ${c.ingredients ? `원재료는 ${c.ingredients}입니다.` : ""} 이름부터 정직한 제품이라 기대가 컸는데, 실제로 열어보니 향부터 달랐습니다.` },
    { time: "01:10", line: `가장 눈에 띄는 건 ${c.usp1}. 그리고 ${c.usp2 || c.usp3}. 특히 ${c.usp3 || c.usp2}라는 점이 일상에서 꾸준히 쓰기 좋은 이유였습니다.` },
    { time: "02:05", line: `첫 번째는 물 1 대 청 1로 수제 에이드를 만들었습니다. 두 번째는 탄산수를 넣어 스파클링을, 세 번째는 우유에 타서 청귤 라떼를 만들어봤는데 세 가지 모두 30초면 충분했습니다.` },
    { time: "02:50", line: `한 스푼만 넣어도 향이 확 퍼집니다. ${c.facts[0] ? `${c.facts[0]}라서 ${c.facts[1] || "활용도가 높습니다"}.` : ""} ${c.facts.find((f) => f.includes("분량")) || ""}라서 한 병이면 꽤 오래 즐길 수 있어요. 향은 은은하고 산미는 뒤에서 받쳐주는 느낌이라 질리지 않습니다.` },
    { time: "03:20", line: `솔직히 말하면 단맛이 과하지 않고 산미가 살아 있어서 매일 아침 부담 없이 마시기 좋았습니다. 아이들도 물에 타준 것을 맛있게 마셨고, 저는 탄산수에 넣어 저녁에 즐겼습니다.` },
    { time: "03:55", line: `보관은 ${c.facts.find((f) => f.includes("보관")) || "냉장 보관을 권장합니다"}. 깨끗한 스푼으로 덜어내면 더 오래 신선하게 즐길 수 있습니다. 가격은 ${c.price || "브랜드 문의"}입니다.` },
    { time: "04:20", line: `${c.target || "홈카페를 즐기는 분"}께 추천합니다. ${c.proof1 ? `${c.proof1}라는 점도 참고하세요.` : ""} 선물용으로도 포장이 깔끔해서 부담이 없습니다. 제 기준에서는 아침 물 한 잔, 오후 탄산수 한 잔, 아이 간식까지 두루 쓰기 좋았습니다.` },
    { time: "04:35", line: `자세한 링크는 설명란과 고정댓글에 남겨뒀습니다. 여러분은 어떤 음료로 즐겨보고 싶으신가요? 댓글로 알려주시면 다음 영상에서 다뤄볼게요. 직접 만들어보시면 차이를 바로 느끼실 수 있습니다. 구독과 좋아요는 큰 힘이 됩니다!` },
  ];
  const body = script.map((s) => `[${s.time}] ${s.line}`).join("\n\n");
  const description = `${c.keyword}을 고민 중이라면? ${c.name}을 직접 확인하고 3가지 음료로 즐겨봤습니다.\n\n✔ ${c.usp1}\n✔ ${c.usp2}\n✔ ${c.usp3}\n\n⏱ 타임라인\n${chapters
    .map((ch) => `${ch.time} ${ch.title}`)
    .join("\n")}\n\n🔗 ${c.link || "프로필 링크"}\n${c.disclosure}`;

  return {
    title,
    body,
    hashtags: hashtagsFor(input, ["유튜브리뷰", "홈카페"]).slice(0, 6),
    meta: {
      angle: c.angle,
      keyword: c.keyword,
      disclosure: c.disclosure,
      titleVariants,
      thumbnailText,
      description,
      tags: [c.keyword, c.shortName, c.category.split("/")[0], c.region, "홈카페", "수제청", "리뷰"].filter(Boolean),
      chapters,
      script,
      pinnedComment: `${c.name} 자세히 보기 → ${c.link || "프로필 링크"}\n어떤 음료로 즐겨보고 싶으신가요?`,
    },
    format: "youtube-script",
    aiModel: "template",
  };
}

/* ============================== GOOGLE SEO ============================== */

function buildGoogleSeo(input: GenInput): GeneratedDraft {
  const c = base(input);
  const title =
    c.variant === "A"
      ? `${c.keyword} 완전 정리: 원재료부터 활용법까지`
      : `${c.keyword} 선택 가이드 2026 — 무엇을 비교해야 할까`;
  const metaTitle = `${c.keyword} 추천 기준과 활용법 | ${c.shortName}`.slice(0, 60);
  const metaDescription = `${c.keyword}을 고를 때 확인할 원재료, 보관법, 활용법을 정리했습니다. ${c.shortName}의 특징과 추천 대상을 솔직하게 안내합니다.`.slice(0, 150);
  const slug = c.keyword.toLowerCase().replace(/\s+/g, "-").replace(/[^\w가-힣-]/g, "") || "guide";

  const body = [
    `# ${c.keyword}, 무엇부터 확인해야 할까`,
    "",
    `${c.keyword}을 찾는 분들이 가장 먼저 던지는 질문은 "어떤 제품을 골라야 하나"입니다. 이 글에서는 ${c.shortName}을 직접 확인한 경험을 바탕으로, 원재료·제조 방식·활용법·보관법까지 정리합니다.`,
    "",
    `## 1. ${c.keyword} 고르는 3가지 기준`,
    `### ① 원재료와 함량을 확인하세요`,
    `${c.ingredients ? `이 제품의 원재료는 ${c.ingredients}입니다. ` : ""}${c.description}`,
    "",
    `### ② 제조 방식과 첨가물을 확인하세요`,
    `${c.usp1}. ${c.usp2 || ""} ${c.usp3 || ""}`.trim(),
    "",
    `### ③ 용도와 용량이 내 생활에 맞는지 보세요`,
    c.facts.length ? c.facts.map((f) => `- ${f}`).join("\n") : "- 용량과 섭취 방법을 확인하세요.",
    "",
    `## 2. ${c.shortName}의 특징`,
    `- ${c.usp1}`,
    `- ${c.usp2}`,
    `- ${c.usp3}`,
    c.proof1 ? `\n근거 자료: ${c.proof1}${c.proof2 ? `, ${c.proof2}` : ""}.` : "",
    "",
    `## 3. 활용법: 물, 탄산수, 우유, 요거트`,
    `기본 비율은 물 1 : 청 1입니다. 기호에 따라 비율을 조절하고, 탄산수나 우유에 넣으면 색다른 음료가 됩니다. 요거트에 곁들이면 아침 식사로도 좋습니다.`,
    "",
    `### 홈카페 레시피 3가지`,
    `1. 청귤 에이드 — 찬물 1컵에 수제청 1큰술을 넣고 잘 저어 얼음을 더합니다.`,
    `2. 청귤 스파클링 — 탄산수 1컵에 수제청 1큰술을 넣고 레몬이나 민트를 곁들입니다.`,
    `3. 청귤 라떼 — 따뜻한 우유 1컵에 수제청 1큰술을 녹이듯 저어 완성합니다.`,
    "",
    `## 4. 구매 전 체크리스트`,
    `- 원재료와 함량이 공개되어 있는가`,
    `- 방부제·색소·향료 등 첨가물 여부`,
    `- 용량과 1회 권장량, 보관 방법`,
    `- 선물용 포장과 배송 가능 여부`,
    `- 실제 후기와 재구매율 같은 근거 자료`,
    "",
    `## 5. 보관 방법과 주의사항`,
    `수제청은 방부제를 넣지 않기 때문에 보관 환경에 따라 맛이 달라질 수 있습니다. 개봉 전에는 직사광선을 피해 서늘한 곳에 두고, 개봉 후에는 냉장고에 보관하세요.`,
    `스푼은 물기가 없는 깨끗한 것을 사용하고, 병 입구에 물이 닿지 않게 덜어내는 것이 오래 신선하게 즐기는 방법입니다.`,
    `여름철에는 특히 냉장 보관을 지키고, 개봉 후 30일 안에 드시는 것을 권장합니다.`,
    factsLineOf(c.a) ||
      "개봉 후에는 냉장 보관하고 가급적 빨리 드시는 것이 좋습니다. 원재료 특성상 침전물이 생길 수 있으나 안심하고 흔들어 드시면 됩니다.",
    "",
    `## 6. 자주 묻는 질문(FAQ)`,
    `**Q. ${c.keyword}은 누구에게 추천하나요?**`,
    `A. ${c.target || "새로운 홈카페 메뉴를 찾는 분"}께 추천합니다.`,
    "",
    `**Q. 아이가 먹어도 되나요?**`,
    `A. 원재료를 확인하고 소량씩 시작해보세요. 카페인이나 첨가물 민감도에 따라 조절이 필요합니다. 물에 충분히 희석해서 주면 아이 간식 음료로도 부담이 적습니다.`,
    "",
    `**Q. 어디서 구매할 수 있나요?**`,
    c.link ? `A. 공식 페이지(${c.link})에서 확인할 수 있습니다.` : `A. 브랜드 공식 채널에서 확인할 수 있습니다.`,
    "",
    `**Q. 보관 기간은 얼마나 되나요?**`,
    "A. 개봉 후에는 반드시 냉장 보관하고, 가급적 30일 안에 드시는 것이 좋습니다. 원재료 특성상 침전물이 생길 수 있으나 안심하고 흔들어 드시면 됩니다.",
    "",
    `## 마무리`,
    `${c.keyword}은 결국 내가 자주 즐길 수 있는지가 중요합니다. ${c.shortName}은 ${c.usp1}는 점에서 ${c.variant === "A" ? "매일 부담 없이 즐기기 좋은 선택" : "선물과 홈카페용으로도 손색없는 선택"}입니다. 원재료와 보관 방법을 꼼꼼히 확인하고 자신의 생활 패턴에 맞게 고르시길 바랍니다.`,
    c.disclosure,
  ].join("\n");

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: c.name,
        description: c.description,
        category: c.category,
        offers: {
          "@type": "Offer",
          price: c.price.replace(/[^\d]/g, "") || undefined,
          priceCurrency: "KRW",
          availability: "https://schema.org/InStock",
          url: c.link || undefined,
        },
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: `${c.keyword}은 누구에게 추천하나요?`,
            acceptedAnswer: { "@type": "Answer", text: `${c.target || "홈카페를 즐기는 분"}께 추천합니다.` },
          },
          {
            "@type": "Question",
            name: `${c.keyword} 보관 방법은?`,
            acceptedAnswer: { "@type": "Answer", text: factsLineOf(c.a) || "개봉 후 냉장 보관을 권장합니다." },
          },
        ],
      },
      { "@type": "Article", headline: title, about: c.keyword, inLanguage: "ko" },
    ],
  };

  return {
    title,
    body,
    hashtags: hashtagsFor(input).slice(0, 4),
    meta: {
      angle: c.angle,
      keyword: c.keyword,
      disclosure: c.disclosure,
      seo: {
        metaTitle,
        metaDescription,
        slug,
        jsonLd,
        internalLinks: [`/guide/${slug}`, `/products/${c.shortName}`, `/faq`],
      },
    },
    format: "seo-article",
    aiModel: "template",
  };
}

function factsLineOf(a: Asset): string {
  const f = a.facts.filter((x) => x.includes("보관") || x.includes("섭취") || x.includes("권장"));
  return f.length ? f.join(" ") : "";
}

/* ============================== MAIN ============================== */

export function templateDraft(input: GenInput): GeneratedDraft {
  switch (input.channel) {
    case "naver-blog":
      return buildNaverBlog(input);
    case "naver-cafe":
      return buildNaverCafe(input);
    case "instagram":
      return buildInstagram(input);
    case "threads":
      return buildThreads(input);
    case "youtube":
      return buildYoutube(input);
    case "google-seo":
      return buildGoogleSeo(input);
    default:
      return buildNaverBlog(input);
  }
}

const AI_SYSTEM = `당신은 대한민국 최고의 홍보 카피라이터이자 채널별 SEO 전문가입니다.
주어진 상품 사실(Content DNA)만 근거로 글을 씁니다. 없는 사실, 수치, 후기를 지어내지 않습니다.
과장·최상급 표현("최고", "1등", "유일", "완벽", "100%")과 번역체를 피하고, 사람이 직접 쓴 듯한 자연스러운 한국어로 작성합니다.
반드시 JSON 객체 하나만 출력합니다: {"title": "...", "body": "...", "hashtags": ["..."]}`;

function aiPrompt(input: GenInput, baseDraft: GeneratedDraft): string {
  const a = input.asset;
  const spec = CHANNEL_SPECS[input.channel];
  return `채널: ${spec.name}
목표: ${spec.goal}
콘텐츠 각도: ${input.angle || "후기형"} / 변형: ${input.variant || "A"}
핵심 키워드: ${input.keyword || a.keywords[0] || a.name}
브랜드: ${input.client.name} (${input.client.brandTone || "담백하고 친근한 톤"})

[Content DNA — 사실 근거]
상품명: ${a.name}
가격: ${a.price}
카테고리: ${a.category}
설명: ${a.description}
원재료: ${a.ingredients}
USP: ${a.usps.join(" / ")}
사실: ${a.facts.join(" / ")}
추천 대상: ${a.target}
실적·후기: ${a.proof.join(" / ")}
금지 표현: ${a.forbidden.join(", ") || "없음"}
링크: ${a.links[0] || "없음"}

[채널 규칙]
${spec.constraints.map((c) => "- " + c).join("\n")}
- 제목 ${spec.titleRange[0]}~${spec.titleRange[1]}자, 본문 ${spec.bodyRange[0]}~${spec.bodyRange[1]}자
- 해시태그 ${spec.hashtagRange[0]}~${spec.hashtagRange[1]}개

[참고 초안 구조 — 이 구조와 사실을 유지하되 더 매력적으로 다시 써주세요]
제목: ${baseDraft.title}
본문:
${baseDraft.body}

[중요]
- 해시태그는 '#' 없이 배열로.
- 대가성 문구(${a.links[0] ? "" : ""}제공받아 작성)를 본문 끝에 포함.
- JSON만 출력.`;
}

export async function generateDraft(input: GenInput, opts: { useAi?: boolean } = {}): Promise<GeneratedDraft> {
  const baseDraft = templateDraft(input);
  if (opts.useAi === false) return baseDraft;
  const model = currentAiModelLabel();
  if (model === "template") return baseDraft;
  try {
    const { data } = await callAiJson<{ title?: string; body?: string; hashtags?: string[] }>(
      AI_SYSTEM,
      aiPrompt(input, baseDraft),
      { maxTokens: 3500, temperature: 0.75 },
    );
    const hashtags = Array.isArray(data.hashtags)
      ? data.hashtags.map((h) => String(h).replace(/^#/, "").trim()).filter(Boolean).slice(0, 10)
      : baseDraft.hashtags;
    return {
      ...baseDraft,
      title: (data.title || baseDraft.title).trim(),
      body: (data.body || baseDraft.body).trim(),
      hashtags: hashtags.length ? hashtags : baseDraft.hashtags,
      aiModel: model,
    };
  } catch (err) {
    return {
      ...baseDraft,
      aiModel: `template (AI 실패: ${err instanceof Error ? err.message.slice(0, 60) : "오류"})`,
    };
  }
}

export function draftToCopy(draft: { title: string; body: string; hashtags: string[] }): string {
  const tags = draft.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  return `${draft.title}\n\n${draft.body}${tags ? `\n\n${tags}` : ""}`;
}
