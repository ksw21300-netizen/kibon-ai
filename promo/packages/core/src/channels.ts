/**
 * 채널 스펙 레지스트리 (스켈레톤)
 * 생성·검수·배포가 모두 이 스펙을 단일 진실로 사용한다.
 * docs/02-channel-matrix.md 와 함께 관리한다.
 */

export type ChannelId =
  | "naver-blog"
  | "naver-cafe"
  | "naver-place"
  | "naver-smartstore"
  | "instagram"
  | "threads"
  | "youtube"
  | "youtube-shorts"
  | "google-seo"
  | "google-business"
  | "wordpress"
  | "tistory"
  | "x"
  | "press-release"
  | "newsletter";

export type ChannelGroup = "naver" | "meta" | "google" | "youtube" | "blog" | "social" | "press";
/** api = 공식 API 자동, browser = 로그인 세션 기반 반자동, export = 복사·ZIP 내보내기 */
export type AutomationTier = "api" | "browser" | "export";

export interface ChannelSpec {
  id: ChannelId;
  name: string;
  group: ChannelGroup;
  tier: AutomationTier;
  formats: string[];
  limits: {
    titleChars?: [number, number];
    bodyChars?: [number, number];
    images?: [number, number];
    imageRatio?: string;
    videoSec?: [number, number];
    hashtags?: [number, number];
  };
  /** 콘텐츠 작성 시 반드시 지킬 규칙 */
  constraints: string[];
  /** 노출 알고리즘이 중시하는 신호 (검수·추천에 사용) */
  exposureSignals: string[];
  /** 자동 배포에 필요한 계정/API 조건 */
  integration: string;
}

export const CHANNEL_SPECS: Record<ChannelId, ChannelSpec> = {
  "naver-blog": {
    id: "naver-blog",
    name: "네이버 블로그",
    group: "naver",
    tier: "browser",
    formats: ["long-form", "review", "how-to", "comparison"],
    limits: { titleChars: [25, 40], bodyChars: [1200, 2500], images: [8, 20], hashtags: [5, 10] },
    constraints: [
      "제목 앞쪽에 핵심 키워드, 첫 문단에 핵심 요약",
      "원본 사진 위주 + 사진마다 설명 문장",
      "소제목 4개 이상, 표/리스트 1개 이상",
      "해시태그 5~10개",
      "대가성 문구 해당 시 명시",
    ],
    exposureSignals: ["C-Rank(주제 집중도·활동성)", "D.I.A.(문서 품질·경험)", "체류시간", "공감·댓글"],
    integration: "공개 글쓰기 API 없음. Phase 2에서 저장된 로그인 세션 + Playwright로 예약 게시.",
  },
  "naver-cafe": {
    id: "naver-cafe",
    name: "네이버 카페",
    group: "naver",
    tier: "browser",
    formats: ["community-post", "review", "tip"],
    limits: { titleChars: [10, 35], bodyChars: [400, 1200], images: [3, 10], hashtags: [0, 5] },
    constraints: [
      "카페 규칙(제목 양식·홍보 게시판·링크 허용 여부) 준수",
      "대화체·경험담 톤, 광고 문구 최소화",
      "지역 카페는 지역명·상호명 자연 포함",
    ],
    exposureSignals: ["카페 내 조회·댓글 반응", "네이버 검색 문서 수집"],
    integration: "공개 API 없음. Phase 2 브라우저 자동화 + 카페별 규칙 프로필.",
  },
  "naver-place": {
    id: "naver-place",
    name: "네이버 플레이스",
    group: "naver",
    tier: "browser",
    formats: ["news", "event", "notice"],
    limits: { titleChars: [10, 30], bodyChars: [300, 800], images: [3, 10] },
    constraints: ["상호·주소·전화(NAP) 일관성", "최신 정보·영업 안내 중심", "과장 표현 금지"],
    exposureSignals: ["저장·길찾기·전화 클릭", "리뷰·사진 수", "소식 최신성"],
    integration: "플레이스 소식은 브라우저 세션 또는 내보내기.",
  },
  "naver-smartstore": {
    id: "naver-smartstore",
    name: "네이버 스마트스토어",
    group: "naver",
    tier: "export",
    formats: ["product-title", "tags", "detail-page-copy", "store-notice"],
    limits: { titleChars: [20, 50], bodyChars: [200, 3000], images: [1, 10], hashtags: [10, 20] },
    constraints: [
      "상품명은 핵심 키워드 앞배치 + 속성(용량·수량·사이즈)",
      "최상급·과장 표현 금지, 필수 표시정보 체크",
      "상세페이지 카피는 섹션 단위로",
    ],
    exposureSignals: ["상품명·속성·태그 일치도", "클릭률(썸네일·가격·리뷰)", "찜·구매 전환", "리뷰 수·평점"],
    integration: "상품명·태그·카피 제안 → 내보내기. 상품 수정 API는 별도 검토.",
  },
  instagram: {
    id: "instagram",
    name: "인스타그램",
    group: "meta",
    tier: "api",
    formats: ["feed", "carousel", "reel-script", "story-copy"],
    limits: { bodyChars: [150, 1500], images: [1, 8], imageRatio: "4:5 또는 1:1", videoSec: [15, 30], hashtags: [3, 8] },
    constraints: [
      "캡션 첫 1~2줄이 훅",
      "저장할 가치가 있는 정보(체크리스트·팁·비교)",
      "릴스는 3초 훅 + 9:16 + 자막",
      "해시태그는 키워드형 3~8개",
    ],
    exposureSignals: ["저장·공유", "댓글", "시청 완주·재시청", "검색 키워드"],
    integration: "Instagram Graph API (비즈니스/크리에이터 계정 + Facebook 페이지 연결).",
  },
  threads: {
    id: "threads",
    name: "스레드",
    group: "meta",
    tier: "api",
    formats: ["short-post", "thread", "image-post"],
    limits: { bodyChars: [50, 500], images: [1, 4] },
    constraints: ["1문장 훅 + 구체적 경험/숫자", "질문형 CTA", "링크는 뒤쪽 또는 댓글"],
    exposureSignals: ["답글·리포스트·인용", "초기 반응 속도"],
    integration: "Threads API.",
  },
  youtube: {
    id: "youtube",
    name: "유튜브 (롱폼)",
    group: "youtube",
    tier: "api",
    formats: ["title", "thumbnail-text", "description", "tags", "chapters", "script", "pinned-comment"],
    limits: { titleChars: [20, 60], bodyChars: [1000, 5000], videoSec: [300, 600] },
    constraints: [
      "제목-썸네일-내용 일치",
      "첫 30초에 보상 예고",
      "챕터·자막·재생목록 클러스터",
      "설명 첫 2줄에 핵심 요약",
    ],
    exposureSignals: ["클릭률(CTR)", "시청 지속시간·만족도", "검색 키워드 일치"],
    integration: "YouTube Data API 업로드 (일일 쿼터 주의).",
  },
  "youtube-shorts": {
    id: "youtube-shorts",
    name: "유튜브 쇼츠",
    group: "youtube",
    tier: "api",
    formats: ["shorts-script", "shorts-title", "shorts-tags"],
    limits: { titleChars: [10, 40], bodyChars: [50, 300], videoSec: [30, 60] },
    constraints: ["3초 훅", "세로 9:16", "자막 필수", "루프 가능한 마무리"],
    exposureSignals: ["스와이프 유지율", "반복 시청", "초기 반응"],
    integration: "YouTube Data API 업로드.",
  },
  "google-seo": {
    id: "google-seo",
    name: "구글 SEO 아티클",
    group: "google",
    tier: "export",
    formats: ["seo-article", "landing-section", "meta", "json-ld", "faq"],
    limits: { titleChars: [30, 60], bodyChars: [1500, 3000], images: [3, 10] },
    constraints: [
      "E-E-A-T: 경험·전문성·근거·출처",
      "네이버 글과 문단 재사용 금지(다른 각도)",
      "H1~H3 구조, 내부링크 3개+, 이미지 alt",
      "JSON-LD(Product/LocalBusiness/FAQ/Article) 생성",
    ],
    exposureSignals: ["검색 의도 적합", "독창적 정보", "기술 SEO(색인·속도·모바일)", "백링크"],
    integration: "워드프레스 자동 게시 또는 내보내기. Search Console 연동은 Phase 3.",
  },
  "google-business": {
    id: "google-business",
    name: "구글 비즈니스 프로필",
    group: "google",
    tier: "api",
    formats: ["gbp-post", "review-reply", "business-description"],
    limits: { bodyChars: [100, 1500], images: [1, 1] },
    constraints: ["NAP 일관성", "최신 정보·이벤트 중심", "리뷰 답글은 2~4문장"],
    exposureSignals: ["로컬 검색 순위", "리뷰·사진·게시물 활동", "길찾기·전화 클릭"],
    integration: "Google Business Profile API (승인 필요).",
  },
  wordpress: {
    id: "wordpress",
    name: "워드프레스",
    group: "blog",
    tier: "api",
    formats: ["article"],
    limits: { titleChars: [30, 60], bodyChars: [1500, 3000], images: [3, 10] },
    constraints: ["H1~H3 구조", "이미지 alt", "내부링크", "JSON-LD"],
    exposureSignals: ["구글 SEO", "체류시간", "백링크"],
    integration: "WordPress REST API + 애플리케이션 비밀번호.",
  },
  tistory: {
    id: "tistory",
    name: "티스토리",
    group: "blog",
    tier: "browser",
    formats: ["article"],
    limits: { titleChars: [25, 50], bodyChars: [1000, 2500], images: [5, 15] },
    constraints: ["구글 SEO 친화 구조", "원본 사진"],
    exposureSignals: ["구글·다음 검색", "체류시간"],
    integration: "공개 API 종료. 브라우저 세션 또는 내보내기.",
  },
  x: {
    id: "x",
    name: "X",
    group: "social",
    tier: "api",
    formats: ["short-post", "thread"],
    limits: { bodyChars: [50, 280], images: [1, 4] },
    constraints: ["1문장 훅 + 구체적 사실", "과도한 해시태그 금지"],
    exposureSignals: ["답글·리포스트·인용", "초기 반응"],
    integration: "X API (유료 등급·쿼터 확인 필요).",
  },
  "press-release": {
    id: "press-release",
    name: "보도자료",
    group: "press",
    tier: "export",
    formats: ["press-release"],
    limits: { titleChars: [20, 50], bodyChars: [1000, 2500], images: [1, 5] },
    constraints: ["제목·리드·본문·인용·회사 소개 구조", "사실·수치 검증"],
    exposureSignals: ["언론 노출", "백링크", "브랜드 검색량"],
    integration: "내보내기(배포는 수동/제휴).",
  },
  newsletter: {
    id: "newsletter",
    name: "이메일 뉴스레터",
    group: "press",
    tier: "export",
    formats: ["newsletter"],
    limits: { titleChars: [20, 50], bodyChars: [800, 2500], images: [1, 5] },
    constraints: ["3~5개 섹션", "수신거부 안내", "제목 30자 내외"],
    exposureSignals: ["오픈율", "클릭률"],
    integration: "내보내기. 이메일 도구 연동은 선택.",
  },
};

/** Phase 1 우선 채널 */
export const PHASE1_CHANNELS: ChannelId[] = [
  "naver-blog",
  "naver-cafe",
  "instagram",
  "youtube",
  "google-seo",
];
