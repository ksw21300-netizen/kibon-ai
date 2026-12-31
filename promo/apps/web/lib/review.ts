import type { Asset, ChannelId, ContentMeta, ReviewFinding } from "./types";
import { CHANNEL_SPECS } from "./channels";

export interface ReviewTarget {
  channel: ChannelId;
  title: string;
  body: string;
  hashtags: string[];
  images: string[];
  meta: ContentMeta;
}

const SUPERLATIVES = ["최고", "1등", "유일", "완벽", "무조건", "100%", "완치", "최상", "전세계"];

const AI_PHRASES = ["결론적으로", "뿐만 아니라", "다양한", "매우", "놀라운", "혁신적인", "차별화된", "고객님들", "잊지 마세요"];

function dnaText(asset: Asset): string {
  return [
    asset.name,
    asset.price,
    asset.category,
    asset.description,
    asset.ingredients,
    ...asset.usps,
    ...asset.facts,
    ...asset.keywords,
    ...asset.proof,
    asset.target,
  ]
    .join(" ")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function findNumbers(text: string): string[] {
  const re = /\d[\d,]*(?:\.\d+)?\s*(?:원|%|g|kg|ml|mL|L|잔|일|개월|시간|분|초|스푼|큰술|명|점)/g;
  const matches = text.match(re) ?? [];
  return Array.from(new Set(matches.map((m) => m.replace(/\s+/g, "").toLowerCase())));
}

export function reviewContent(target: ReviewTarget, asset: Asset): {
  findings: ReviewFinding[];
  score: number;
  passed: boolean;
} {
  const findings: ReviewFinding[] = [];
  const spec = CHANNEL_SPECS[target.channel];
  const fullText = `${target.title}\n${target.body}`;

  /* ---- 1. Fact ---- */
  const dna = dnaText(asset);
  const numbers = findNumbers(fullText);
  const missing = numbers.filter((n) => !dna.includes(n));
  if (missing.length === 0) {
    findings.push({ type: "fact", result: "pass", message: "수치·가격이 Content DNA와 일치합니다." });
  } else {
    findings.push({
      type: "fact",
      result: "warn",
      message: `Content DNA에서 확인되지 않는 수치: ${missing.slice(0, 3).join(", ")}`,
    });
  }
  if (!target.body.trim()) {
    findings.push({ type: "fact", result: "fail", message: "본문이 비어 있습니다." });
  }

  /* ---- 2. Compliance ---- */
  const forbidden = asset.forbidden.filter((w) => w.trim() && fullText.includes(w.trim()));
  if (forbidden.length) {
    findings.push({ type: "compliance", result: "fail", message: `금지 표현 사용: ${forbidden.join(", ")}` });
  }
  const superlatives = SUPERLATIVES.filter(
    (w) => fullText.includes(w) && !forbidden.includes(w),
  );
  if (superlatives.length) {
    findings.push({
      type: "compliance",
      result: "warn",
      message: `과장·최상급 표현 검토 필요: ${superlatives.join(", ")} (근거가 없으면 순화하세요)`,
    });
  }
  const hasDisclosure = Boolean(target.meta.disclosure || /제공받아|협찬|광고/.test(target.body));
  if (!hasDisclosure) {
    findings.push({ type: "compliance", result: "warn", message: "대가성 문구가 없습니다. 협찬·제공 시 표시가 필요합니다." });
  }
  if (!forbidden.length && !superlatives.length && hasDisclosure) {
    findings.push({ type: "compliance", result: "pass", message: "금지 표현 없음 · 대가성 문구 포함." });
  }

  /* ---- 3. Channel fit ---- */
  const titleLen = target.title.length;
  const bodyLen = target.body.replace(/\s/g, "").length;
  const [tMin, tMax] = spec.titleRange;
  const [bMin, bMax] = spec.bodyRange;
  const [hMin, hMax] = spec.hashtagRange;

  if (!target.title.trim()) {
    findings.push({ type: "channel", result: "fail", message: "제목이 비어 있습니다." });
  } else if (titleLen < tMin || titleLen > tMax) {
    findings.push({
      type: "channel",
      result: "warn",
      message: `제목 ${titleLen}자 — 권장 ${tMin}~${tMax}자`,
    });
  }

  if (bodyLen < bMin * 0.6) {
    findings.push({ type: "channel", result: "fail", message: `본문이 너무 짧습니다 (${bodyLen}자 / 권장 ${bMin}자 이상)` });
  } else if (bodyLen < bMin || bodyLen > bMax * 1.25) {
    findings.push({ type: "channel", result: "warn", message: `본문 ${bodyLen}자 — 권장 ${bMin}~${bMax}자` });
  }

  const tagCount = target.hashtags.length;
  if (tagCount < hMin || tagCount > hMax) {
    findings.push({ type: "channel", result: "warn", message: `해시태그 ${tagCount}개 — 권장 ${hMin}~${hMax}개` });
  }

  const [iMin] = spec.imageRange;
  if (target.images.length < iMin) {
    findings.push({
      type: "channel",
      result: target.channel === "instagram" ? "fail" : "warn",
      message: `이미지 ${target.images.length}장 — 최소 ${iMin}장 권장`,
    });
  }
  if (bodyLen >= bMin * 0.6 && titleLen >= tMin && titleLen <= tMax && tagCount >= hMin && tagCount <= hMax) {
    findings.push({ type: "channel", result: "pass", message: `채널 규격 충족 (${spec.name}: 제목 ${titleLen}자 · 본문 ${bodyLen}자)` });
  }

  /* ---- 4. Quality ---- */
  const keyword = target.meta.keyword || asset.keywords[0];
  if (keyword && !fullText.includes(keyword)) {
    findings.push({ type: "quality", result: "warn", message: `핵심 키워드 "${keyword}"가 본문에 없습니다.` });
  }
  const aiHits = AI_PHRASES.filter((p) => fullText.includes(p));
  if (aiHits.length >= 2) {
    findings.push({ type: "quality", result: "warn", message: `상투적 표현 ${aiHits.length}종: ${aiHits.slice(0, 4).join(", ")}` });
  }
  const sentences = fullText
    .split(/[.\n!?]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 18);
  const dup = sentences.find((s, i) => sentences.indexOf(s) !== i);
  if (dup) {
    findings.push({ type: "quality", result: "warn", message: `동일 문장이 반복됩니다: "${dup.slice(0, 30)}…"` });
  }
  if (/(!!|ㅋㅋㅋㅋ|~~~)/.test(fullText)) {
    findings.push({ type: "quality", result: "warn", message: "과한 감탄·반복 기호가 있습니다." });
  }
  if (!aiHits.length && !dup) {
    findings.push({ type: "quality", result: "pass", message: "문장 품질 양호 — 상투구·중복 문장 없음." });
  }

  const failCount = findings.filter((f) => f.result === "fail").length;
  const warnCount = findings.filter((f) => f.result === "warn").length;
  const score = Math.max(0, Math.min(100, 100 - failCount * 20 - warnCount * 5));
  return { findings, score, passed: failCount === 0 };
}

/** 자동 수정: 금지 표현·과장 표현 순화, 해시태그 정리, 대가성 문구 보완 */
export function autoFixContent(target: ReviewTarget, asset: Asset): ReviewTarget {
  let title = target.title;
  let body = target.body;
  const replacements: [RegExp, string][] = [
    [/최고/g, "든든한"],
    [/1등/g, "앞서가는"],
    [/유일/g, "드문"],
    [/완벽/g, "매끄러운"],
    [/무조건/g, "대체로"],
    [/100%/g, "높은 만족도의"],
    [/완치/g, "도움"],
    [/혁신적인/g, "새로운"],
    [/차별화된/g, "특별한"],
    [/결론적으로/g, "정리하면"],
    [/뿐만 아니라/g, "그리고"],
    [/매우/g, "꽤"],
  ];
  for (const word of asset.forbidden) {
    if (!word.trim()) continue;
    const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    title = title.replace(re, "");
    body = body.replace(re, "");
  }
  for (const [re, rep] of replacements) {
    title = title.replace(re, rep);
    body = body.replace(re, rep);
  }
  title = title.replace(/\s{2,}/g, " ").trim();
  body = body.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();

  const spec = CHANNEL_SPECS[target.channel];
  const [hMin, hMax] = spec.hashtagRange;
  let hashtags = Array.from(new Set(target.hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean)));
  if (hashtags.length > hMax) hashtags = hashtags.slice(0, hMax);
  if (hashtags.length < hMin) {
    for (const k of asset.keywords) {
      const t = k.replace(/\s+/g, "");
      if (!hashtags.includes(t)) hashtags.push(t);
      if (hashtags.length >= hMin) break;
    }
  }
  let meta = { ...target.meta };
  const disclosure = meta.disclosure || "※ 본 콘텐츠는 브랜드로부터 제품을 제공받아 솔직하게 작성했습니다.";
  if (!/제공받아|협찬|광고/.test(body)) {
    body = `${body}\n\n${disclosure}`;
  }
  meta = { ...meta, disclosure };

  return { ...target, title, body, hashtags, meta };
}
