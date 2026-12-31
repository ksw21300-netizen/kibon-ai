# NOVIS PROMO — AI 홍보 마케팅 OS

상품 하나를 넣으면 **네이버 블로그 · 네이버 카페 · 인스타그램 · 스레드 · 유튜브 · 구글 SEO**까지
채널에 맞는 콘텐츠를 **스스로 기획 · 작성 · 검수 · 발행 · 학습**하는 AI 홍보 플랫폼.
홍보대행사처럼 여러 고객사(브랜드)를 한 워크스페이스에서 운영할 수 있고, 1인 사업자도 그대로 쓸 수 있다.

> **Phase 1 구현 완료 · 바로 실행 가능.** 기존 `NOVIS CHAT`(저장소 루트)은 건드리지 않고 `promo/` 아래 독립 앱으로 만들었다.
> 실행하면 샘플 고객사 **청귤하루**(제주 청귤 수제청 500g · 19,900원)가 자동 시딩되고, 45초마다 자동 운영 엔진이 콘텐츠를 생성·검수·발행한다.

## 핵심 루프

```
[상품·자료] → [Content DNA] → [키워드 클러스터·5일 플랜] → [6채널 콘텐츠 생성] → [AI 4종 검수·자동 수정]
      → [승인 or 자동 승인] → [미리보기/실제 발행] → [성과 지표] → [승리 패턴 추출] → 다음 캠페인
```

## 빠른 시작

```bash
cd promo
pnpm install        # 최초 1회 (pnpm 12+)
pnpm dev            # http://localhost:3210
```

- macOS에서는 `promo/start.command`를 더블클릭해도 된다(의존성 설치 후 서버 실행 + 브라우저 열기).
- 첫 요청/서버 시작 시 SQLite DB와 샘플 데이터가 `apps/web/data/`에 자동 생성된다.
- 데이터 초기화: 서버를 끄고 `apps/web/data/` 폴더를 삭제하면 다음 실행 때 다시 시딩된다.
- 테스트: `cd promo && pnpm test` (파이프라인·6채널 생성·검수·미리보기 발행·자동 틱 검증)
- 프로덕션 빌드: `cd promo && pnpm build && pnpm start`

## 구현된 기능

### 1. 고객사 · 상품 DNA
- **멀티 클라이언트(Agency OS)**: 사이드바에서 고객사 전환. 상품·캠페인·콘텐츠·계정·성과가 고객사별로 분리된다.
- **Content DNA**: 상품명·가격·설명·USP·검증 가능한 사실(facts)·핵심 키워드·금지어·후기 포인트·링크·이미지(업로드/샘플)를 저장.
  모든 생성 콘텐츠는 이 DNA만 근거로 만들어지고, 검수 단계에서 숫자·금지어를 역검증한다.
- **예상 키워드 클러스터**: 정보형/상업형/로컬형/전환형 4개 의도로 자동 확장(최대 28개).

### 2. 캠페인 · 플랜
- 캠페인 목표(인지도/문의/판매/리뷰), 채널 선택, 하루 생산량 설정 → **5일 발행 캘린더** 자동 설계(채널별 앵글·키워드 배정).
- 플랜이 소진되면 자동 운영이 **새 주제로 플랜을 무한 연장**한다.
- 항목별 개별 생성, 예정 플랜 일괄 생성, 캠페인 단위 승인분 일괄 발행.

### 3. 6채널 콘텐츠 스튜디오
- 채널별 규격(제목/본문/이미지/해시태그 길이)에 맞춘 한국어 초안 생성. 앵글 6종(후기형·꿀팁형·비교형·Q&A형·로컬형·신제품 소식) + A/B 변형 재생성.
- **AI 모델(OpenAI 호환: Claude·Gemini·Solar·OpenAI·Venice·Ollama + Claude 구독 Code CLI)** 연결 시 AI가 집필하고, 키·CLI가 없거나 실패하면 **내장 템플릿 엔진**이 자동 폴백한다. 템플릿만으로도 6개 채널 모두 검수 100점 품질.
- **Claude 구독(Claude Code CLI)**: Claude Pro/Max 구독이 있으면 API 키·종량제 결제 없이 `claude auth login` 로그인만으로 Claude가 집필한다. 설정 → AI 모델에서 ‘Claude 구독 (Claude Code CLI)’ 프리셋 선택(모델: sonnet/opus/haiku), CLI 설치·로그인 상태와 연결 테스트를 화면에서 확인.
- **카드 이미지 자동 생성(sharp)**: 인스타/스레드/카페/블로그는 1080×1350, 유튜브 1280×720, SEO 1200×630. 상품 사진 위에 그라데이션+헤드라인+가격 오버레이.
- 유튜브: 제목 3안·썸네일 문구·설명란·챕터·타임라인 대본. 구글 SEO: 메타 타이틀/설명·슬러그·JSON-LD·OG 이미지.
- **미리보기**: 채널별 실제 UI 목업(인스타 폰 프레임, 스레드, 네이버 블로그/카페, 유튜브, 구글 SERP).
- **편집**: 제목·본문·해시태그·슬라이드 문구·유튜브/SEO 메타 편집 → 저장 시 재검수. 클립보드 복사, ZIP 내보내기.

### 4. AI 검수 + 자동 수정
- 4개 카테고리 검수: **팩트 체크**(가격·숫자가 DNA와 일치하는지), **컴플라이언스**(금지어·최상급·광고 표기), **채널 규격**(길이·해시태그·이미지 수), **품질**(키워드 포함·AI 상투어·중복 문장).
- 점수 = 100 − 실패×20 − 경고×5. **자동 수정**은 금지어/최상급/AI 상투어를 안전 표현으로 치환하고 해시태그·광고 표기를 보정한다.
- 자동 승인 기준: 검수 실패 0 & 점수 80 이상.

### 5. 자동 운영 엔진 (Continuous Mode)
- Next.js `instrumentation.ts`에서 서버 시작 시 스케줄러 가동(9초 후 첫 틱, 이후 **45초마다**).
- 매 틱: 활성 캠페인별 오늘 생성량 확인 → 부족하면 예정 플랜(없으면 새 플랜 생성) → 생성 → 자동 승인 → 발행 → 활동 로그.
- 하루 목표(1~12개)까지 자동으로 채우고, 목표 달성 후에는 다음 날 플랜을 미리 준비한다.
- 배포 센터/대시보드에서 켜고 끄기, 즉시 1회 실행, 목표·발행 방식·AI 사용 여부 변경 가능.

### 6. 배포
- **미리보기 발행(기본)**: 로그인 없이 `/p/[contentId]`에 게시되고, 시간 경과에 따라 늘어나는 시뮬레이션 지표를 기록해 성과 분석 루프를 완성한다.
- **실제 발행(계정 연결 시)**:
  - 인스타그램 · 스레드: Meta Graph API(컨테이너 생성 → 게시 → permalink). `public_base_url` 필요.
  - 네이버 블로그: Playwright 저장 로그인 세션 기반 브라우저 자동화(베타). SmartEditor One에서 제목·본문 붙여넣기, 이미지 최대 3장 첨부, 태그 입력, 발행 설정 모달 확인까지 자동 처리한다.
  - 네이버 로그인: 화면이 있는 로컬 환경은 설정 → 채널 계정 → ‘네이버 로그인 창 열기’ → 로그인 후 창을 닫으면 세션 저장. 클라우드/헤드리스 환경은 `node scripts/naver-auto-login.mjs <네이버ID> <env파일>`(env에 `NAVER_PASSWORD`, 해외 로그인 차단 시 `NAVER_PHONE`)로 로그인한다. `NID_AUT`/`NID_SES` 세션 쿠키는 `data/browser/naver-state.json`에 저장되어 브라우저를 닫아도 유지된다.
  - 네이버 카페: 같은 세션 기반 브라우저 자동화(베타). 새 카페 글쓰기 화면에서 게시판을 **이름(`menu_name`)으로 선택**하고(URL의 `menuId`는 자동 선택되지 않음), 게시판 기본 안내문을 지운 뒤 제목·본문·이미지(최대 3장)를 입력하고 `등록` 버튼으로 게시한다. 계정 설정에 `cafe_id`, `menu_id`, `menu_name`이 모두 필요하다. (부산맘 카페 `신입-수다방` 실제 게시 검증 완료)
  - 실패 시 오류·스크린샷 기록, 재시도 버튼.
  - 유튜브: 대본·메타·썸네일 생성 + ZIP(영상 파일 업로드는 Phase 2). 구글 SEO: 아티클·메타·JSON-LD·OG 이미지 + ZIP/붙여넣기.
- 실제 발행이 실패하거나 계정이 미연결이면 **미리보기로 자동 폴백**하고 발행 기록에 남긴다.
- **내보내기 ZIP**: 콘텐츠/캠페인 단위 폴더에 `post.txt`, `meta.json`, `images/`, 채널별 가이드 포함.

### 7. 성과 분석 · 학습 루프
- 총 조회·참여·참여율·클릭·전환, 7일 추이, 채널별 표, 톱 콘텐츠.
- **승리 패턴 자동 추출**: 최고 참여율 채널, 유입 채널, 고성능 앵글/키워드, 제목 길이 효과, 발행 시간대, 최고 검색 순위.
- 다음 액션 추천 + 지표 새로고침(시뮬레이션 지표 갱신).
- 현재 지표는 미리보기 발행용 시뮬레이션이며(배너로 명시), 실제 계정 연동 수집은 Phase 2다.

### 8. 설정
- AI 프리셋 카드(Claude API/Claude 구독 CLI/Gemini/Solar/OpenAI/Venice/Ollama) + 연결 테스트 + 키 로컬 저장. Claude 구독 CLI는 설치·로그인 상태를 표시한다.
- 채널별 계정/토큰/핸들/상태 관리, 네이버 로그인 세션 실행, 공개 Base URL, 자동 운영 기본값.

## 샘플 상품
- 고객사: **청귤하루** (제주 · 식품/수제청)
- 상품: **제주 청귤 수제청 500g · 19,900원**
- DNA: 제주산 청귤 55% + 유기농 원당 45%, 방부제·색소·향료 무첨가, 저온 숙성, 홈카페 활용, 산지 직송 등
- 샘플 이미지: `apps/web/public/samples/photo-1..4.png`(제품컷), `hero/drink/farm/detail.png`(배너)
- 시드 콘텐츠 6개(블로그·인스타·SEO 발행 완료 / 카페·스레드 승인 대기 / 유튜브 승인 완료) + 5일 플랜 13개

## AI 모델 추천
| 조합 | 모델 | 용도 |
| --- | --- | --- |
| ① 품질 최우선 | **Claude Sonnet 4.5** + Gemini 2.5 Flash | 최종 카피·롱폼 블로그·캠페인 기획 / 대량 초안·이미지 |
| ② 가성비 대량 | **Upstage Solar Pro 2** + Gemini 2.5 Flash | 한국어 블로그·카페 대량 생산 (국내 서버·저비용) |
| ③ 무료·로컬 | **Claude 구독(Code CLI)** 또는 **Ollama** | Claude Pro/Max 구독 그대로 사용(API 키 불필요) / 완전 로컬·무료 |

키가 없으면 템플릿 엔진으로 전체 기능이 동작한다. 모델 라우팅(저비용 모델 초안 → 고성능 모델 윤문 → 경량 검수)은 Phase 2에서 본격화한다.

## 채널 자동화 등급
- **A · 공식 API**: 인스타그램, 스레드 — 자동 게시 구현됨(Meta 토큰 필요)
- **B · 브라우저 세션**: 네이버 블로그, 네이버 카페 — 자동 게시 어댑터 구현(베타, 로그인 세션 필요)
- **C · 내보내기**: 유튜브(대본·메타·썸네일), 구글 SEO(아티클·메타·JSON-LD) — ZIP/복사로 게시, 업로드 API는 Phase 2
- **추가 추천 채널**: 네이버 플레이스, 네이버 스마트스토어, 유튜브 쇼츠/인스타 릴스, 구글 비즈니스 프로필, 보도자료·뉴스레터, X·링크드인

## 기술 스택 (구현)
- **Next.js 16.5.3 (App Router, Turbopack)** + React 19 + TypeScript + **Tailwind CSS v4**
- **SQLite + better-sqlite3 (직접 SQL)** — 로컬 파일 `apps/web/data/novis-promo.db`. 설치·운영이 단순하고 맥 로컬 배포에 적합.
  (설계 문서의 Postgres + 워커 구조는 Phase 2 확장안이며, 현재는 단일 앱 + 인프로세스 스케줄러로 동일한 루프를 구현했다.)
- **sharp** — 카드/썸네일/OG 이미지 합성, **Playwright-core** — 네이버 브라우저 자동화, **JSZip** — 내보내기
- **vitest** — 파이프라인 통합 테스트

```
promo/
├─ apps/web/
│  ├─ app/                 페이지(대시보드·고객사·상품·캠페인·스튜디오·배포·성과·설정·미리보기) + API 라우트
│  ├─ components/          Sidebar·AppShell·ContentEditor·ContentPreview·SettingsPanel 등
│  ├─ lib/                 db·store·channels·ai·claude-cli·generator·review·images·planner·pipeline·publisher·adapters·scheduler·insights·seed
│  ├─ scripts/             make-sample-images.mjs, naver-login.mjs, naver-auto-login.mjs
│  ├─ tests/               pipeline.test.ts
│  └─ instrumentation.ts   스케줄러 부트스트랩
├─ packages/core/          채널 정의·도메인 타입(스켈레톤)
└─ docs/                   설계 문서 01~06 + 구조도
```

## 환경 변수 (선택)
- AI 키: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `UPSTAGE_API_KEY`, `VENICE_API_KEY` 또는 `NOVIS_AI_API_KEY`/`NOVIS_AI_BASE_URL`/`NOVIS_AI_MODEL` (설정 화면에서 저장해도 됨)
- `NOVIS_DATA_DIR`: DB·미디어·브라우저 세션 저장 경로(기본 `apps/web/data`)
- `PUBLIC_BASE_URL`: Meta API가 이미지를 가져갈 공개 URL(설정 화면의 공개 Base URL과 동일)
- `CHROME_PATH`: 네이버 자동화/로그인용 Chrome 경로(미지정 시 자동 탐지)
- `NAVER_HEADLESS`: `1`이면 헤드리스 강제, `0`이면 창 표시(미지정 시 Linux·DISPLAY 없음이면 헤드리스)
- `NAVER_PASSWORD` / `NAVER_PHONE`: `scripts/naver-auto-login.mjs` 클라우드 로그인용(비밀번호는 별도 env 파일 권장, 휴대전화는 해외 로그인 차단 시에만)
- `CLAUDE_CLI_PATH`: Claude Code CLI 경로(미지정 시 PATH·홈 디렉터리에서 자동 탐지)

## 알려진 한계 (Phase 2 예정)
- 네이버 블로그/카페 브라우저 자동화는 SmartEditor/카페 UI 변경에 취약할 수 있는 **베타**다. 실패 시 스크린샷과 오류가 기록되며, 복사/ZIP 폴백을 항상 제공한다. 네이버 블로그는 SmartEditor One 대응 완료(제목·본문·이미지 3장·태그·발행 모달). 네이버 카페는 새 카페 에디터 대응 완료(게시판 이름 선택·기본 안내문 제거·제목/본문/이미지·등록).
- 카페 게시판 규칙(광고글 제한·등업 조건)은 카페마다 다르다. 새 카페 글쓰기 드롭다운에 실제로 보이는 게시판 이름을 `menu_name`에 그대로 넣어야 한다.
- 실제 인스타·스레드 게시는 Meta 앱 권한·토큰·공개 이미지 URL이 필요하다. 유튜브 영상 업로드는 MP4가 필요해 대본·메타·썸네일까지만 자동화했다.
- 성과 지표는 실제 계정 연동 전까지 시뮬레이션이다. Search Console·Instagram Insights 수집, 예약 발행 캘린더, PDF 리포트, 승인 포털, 모델 라우팅은 다음 단계다.

## 문서
- [01. 제품·시스템 구조](docs/01-architecture.md)
- [02. 채널 매트릭스](docs/02-channel-matrix.md)
- [03. 알고리즘 플레이북](docs/03-algorithms.md)
- [04. 데이터 모델](docs/04-data-model.md)
- [05. 로드맵](docs/05-roadmap.md)
- [06. 결정 사항](docs/06-decisions.md)
- 구조도: [docs/diagrams/system.png](docs/diagrams/system.png)
