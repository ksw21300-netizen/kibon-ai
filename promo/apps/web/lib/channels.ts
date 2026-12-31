import type { ChannelId } from "./types";

export interface ChannelSpec {
  id: ChannelId;
  name: string;
  short: string;
  color: string;
  soft: string;
  tier: "api" | "browser" | "preview";
  goal: string;
  titleRange: [number, number];
  bodyRange: [number, number];
  imageRange: [number, number];
  hashtagRange: [number, number];
  constraints: string[];
  signals: string[];
  integration: string;
}

export const CHANNEL_SPECS: Record<ChannelId, ChannelSpec> = {
  "naver-blog": {
    id: "naver-blog",
    name: "네이버 블로그",
    short: "블로그",
    color: "#03c75a",
    soft: "#e7f9ee",
    tier: "browser",
    goal: "네이버 검색 상위노출 (C-Rank · D.I.A.)",
    titleRange: [24, 44],
    bodyRange: [1200, 2600],
    imageRange: [3, 20],
    hashtagRange: [5, 10],
    constraints: [
      "제목 앞쪽에 핵심 키워드, 첫 문단에 핵심 요약",
      "원본 사진 + 사진 설명, 소제목 4개 이상",
      "표·리스트·FAQ로 체류시간 확보",
      "해시태그 5~10개, 대가성 문구 해당 시 명시",
      "실제 경험·구체적 수치 중심, 과장 표현 금지",
    ],
    signals: ["C-Rank 주제 집중도", "D.I.A. 문서 품질·경험", "체류시간", "공감·댓글"],
    integration: "공개 글쓰기 API 없음 → 로그인 세션 + 브라우저 자동화(베타) 또는 내보내기",
  },
  "naver-cafe": {
    id: "naver-cafe",
    name: "네이버 카페",
    short: "카페",
    color: "#1ec800",
    soft: "#e9fbe5",
    tier: "browser",
    goal: "커뮤니티 반응 + 네이버 문서 수집",
    titleRange: [10, 38],
    bodyRange: [450, 1300],
    imageRange: [2, 10],
    hashtagRange: [0, 6],
    constraints: [
      "카페 규칙(제목 양식·홍보 게시판·링크 허용) 준수",
      "대화체·경험담 톤, 광고 문구 최소화",
      "질문형 도입과 댓글 유도, 지역명·상호명 자연 포함",
    ],
    signals: ["카페 내 조회·댓글", "네이버 검색 문서 수집", "회원 반응"],
    integration: "공개 API 없음 → 로그인 세션 + 브라우저 자동화(베타) 또는 내보내기",
  },
  instagram: {
    id: "instagram",
    name: "인스타그램",
    short: "인스타",
    color: "#d6338f",
    soft: "#fdebf5",
    tier: "api",
    goal: "저장·공유·릴스 시청으로 도달 확장",
    titleRange: [8, 40],
    bodyRange: [180, 1400],
    imageRange: [1, 6],
    hashtagRange: [3, 8],
    constraints: [
      "캡션 첫 1~2줄이 훅 (더보기 전에 보이는 부분)",
      "저장할 가치가 있는 정보: 체크리스트·팁·비교",
      "카드 이미지 4:5, 문구 오버레이·로고·가격",
      "해시태그는 키워드형 3~8개",
    ],
    signals: ["저장·공유", "댓글", "시청 완주·재시청", "검색 키워드"],
    integration: "Instagram Graph API (비즈니스 계정 + Facebook 페이지 연결 + 토큰)",
  },
  threads: {
    id: "threads",
    name: "스레드",
    short: "스레드",
    color: "#111111",
    soft: "#efefef",
    tier: "api",
    goal: "답글·리포스트로 대화형 확산",
    titleRange: [8, 60],
    bodyRange: [80, 500],
    imageRange: [0, 2],
    hashtagRange: [0, 3],
    constraints: [
      "1문장 훅 + 구체적 경험·숫자",
      "질문형 CTA로 답글 유도",
      "링크는 본문 뒤쪽 또는 댓글, 과도한 해시태그 금지",
    ],
    signals: ["답글·리포스트·인용", "초기 반응 속도", "프로필 방문"],
    integration: "Threads API (토큰 + 스레드 사용자 ID)",
  },
  youtube: {
    id: "youtube",
    name: "유튜브",
    short: "유튜브",
    color: "#e03131",
    soft: "#fdeaea",
    tier: "api",
    goal: "클릭률(CTR) × 시청 지속시간",
    titleRange: [16, 60],
    bodyRange: [900, 4000],
    imageRange: [1, 1],
    hashtagRange: [3, 10],
    constraints: [
      "제목·썸네일·내용 일치, 제목 3안 준비",
      "첫 30초에 보상 예고, 챕터·자막·재생목록",
      "설명 첫 2줄에 핵심 요약, 고정댓글 CTA",
    ],
    signals: ["클릭률(CTR)", "시청 지속시간·만족도", "검색 키워드 일치"],
    integration: "YouTube Data API (업로드 쿼터) · 현재는 대본·메타 생성 + 썸네일",
  },
  "google-seo": {
    id: "google-seo",
    name: "구글 SEO",
    short: "구글",
    color: "#2563eb",
    soft: "#e8f0fe",
    tier: "preview",
    goal: "구글 검색 유입 · E-E-A-T · 구조화 데이터",
    titleRange: [28, 60],
    bodyRange: [1500, 3200],
    imageRange: [1, 6],
    hashtagRange: [0, 5],
    constraints: [
      "E-E-A-T: 직접 경험·근거·출처·한계점",
      "네이버 글과 다른 각도·구조 (문단 재사용 금지)",
      "H1~H3 구조, 내부링크 3개+, 이미지 alt",
      "JSON-LD(Product/Article/FAQPage) 생성",
    ],
    signals: ["검색 의도 적합", "독창적 정보", "기술 SEO(색인·속도·모바일)", "백링크"],
    integration: "워드프레스 자동 게시 또는 내보내기 · Search Console은 Phase 3",
  },
};

export const PRIMARY_CHANNELS: ChannelId[] = [
  "naver-blog",
  "naver-cafe",
  "instagram",
  "threads",
  "youtube",
  "google-seo",
];

export function channelName(id: string): string {
  return CHANNEL_SPECS[id as ChannelId]?.name ?? id;
}

export function channelColor(id: string): string {
  return CHANNEL_SPECS[id as ChannelId]?.color ?? "#78736a";
}

export function channelSoft(id: string): string {
  return CHANNEL_SPECS[id as ChannelId]?.soft ?? "#efede7";
}

export const EXTRA_CHANNEL_IDEAS = [
  { name: "네이버 플레이스", why: "매장·로컬 비즈니스는 저장·길찾기·리뷰가 구매로 직결됩니다." },
  { name: "네이버 스마트스토어", why: "상품명 SEO·태그·상세 카피 최적화로 검색 유입과 전환을 함께 올립니다." },
  { name: "유튜브 쇼츠 / 인스타 릴스", why: "같은 소재로 짧은 영상을 여러 개 만들어 도달을 빠르게 늘립니다." },
  { name: "구글 비즈니스 프로필", why: "로컬 검색·지도 노출과 리뷰 관리를 자동화합니다." },
  { name: "보도자료 · 뉴스레터", why: "백링크와 재구매 채널을 만들고 브랜드 신뢰도를 쌓습니다." },
  { name: "X(트위터) · 링크드인", why: "업종에 따라 B2B·전문가 타깃 확산에 효과적입니다." },
];
