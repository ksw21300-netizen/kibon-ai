export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Asia/Seoul 기준 YYYY-MM-DD */
export function kstDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function kstDateAdd(days: number, from: Date = new Date()): string {
  const d = new Date(from.getTime() + days * 86400000);
  return kstDate(d);
}

export function kstRange(dateStr: string): { start: string; end: string } {
  const start = new Date(`${dateStr}T00:00:00+09:00`);
  const end = new Date(start.getTime() + 86400000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function kstTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function kstDateTimeFull(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function jsonParse<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function truncate(s: string, n: number): string {
  const chars = Array.from(s);
  return chars.length > n ? chars.slice(0, n).join("").trimEnd() + "…" : s;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("ko-KR").format(n);
}

export const STATUS_META: Record<
  string,
  { label: string; color: string; bg: string }
> = {
  draft: { label: "초안", color: "#6b665e", bg: "#efede7" },
  review: { label: "검수 중", color: "#b45309", bg: "#fef3e2" },
  needs_approval: { label: "승인 대기", color: "#b45309", bg: "#fef3e2" },
  approved: { label: "승인됨", color: "#1d4ed8", bg: "#e8f0fe" },
  published: { label: "발행됨", color: "#047857", bg: "#e2f7f3" },
  failed: { label: "발행 실패", color: "#b91c1c", bg: "#fdeaea" },
  planned: { label: "예정", color: "#6b665e", bg: "#efede7" },
  generated: { label: "생성됨", color: "#047857", bg: "#e2f7f3" },
  skipped: { label: "건너뜀", color: "#9b978f", bg: "#efede7" },
  active: { label: "운영 중", color: "#047857", bg: "#e2f7f3" },
  paused: { label: "일시정지", color: "#b45309", bg: "#fef3e2" },
  done: { label: "완료", color: "#6b665e", bg: "#efede7" },
  connected: { label: "연결됨", color: "#047857", bg: "#e2f7f3" },
  demo: { label: "미리보기 모드", color: "#b45309", bg: "#fef3e2" },
  needs_login: { label: "로그인 필요", color: "#b91c1c", bg: "#fdeaea" },
  error: { label: "오류", color: "#b91c1c", bg: "#fdeaea" },
};

export function formatLabel(format: string): string {
  return (
    {
      blog: "블로그 포스팅",
      "cafe-post": "카페 글",
      carousel: "카드뉴스",
      thread: "스레드 포스트",
      "youtube-script": "영상 대본",
      "seo-article": "SEO 아티클",
    }[format] ?? format
  );
}
