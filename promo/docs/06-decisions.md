# 06. 진행 전 결정 사항

아래는 추천안이다. **"추천대로 진행"이라고 하면 이대로 Phase 1을 시작한다.**
바꾸고 싶은 항목만 말해도 된다.

## 1. 어디에 만들까?

- **추천**: `promo/` 아래 **독립 Next.js 앱**으로 새로 만든다. 기존 NOVIS CHAT은 그대로 유지.
- 대안: NOVIS CHAT 안에 메뉴로 통합. (기존 앱 영향·로컬 전용 제약 있음)

## 2. 첫 타깃 고객

- **추천**: **홍보대행사(여러 고객사 관리) 중심 + 1인 셀프 홍보 겸용.**
  구조는 처음부터 멀티테넌트(워크스페이스 → 고객사)로 만들되, 혼자 쓰면 고객사 1개처럼 단순하게 보이게.
- 대안: 내 상품 하나만 홍보하는 단일 브랜드 도구로 단순하게 시작.

## 3. Phase 1 채널 우선순위

- **추천**: ① 네이버 블로그 ② 네이버 카페 ③ 인스타그램 ④ 유튜브(대본·메타) ⑤ 구글 SEO·플레이스
- 대안: 채널을 2~3개로 줄이고 깊게 (예: 네이버 블로그·카페만).

## 4. 배포 자동화 수준

- **추천**:
  - Phase 1: **내보내기(복사·이미지 ZIP)** — 로그인·API 없이 100% 안전하게 출시
  - Phase 2: 공식 API 자동 게시(인스타·스레드·유튜브·워드프레스) + **네이버 블로그·카페는 사용자 로그인 세션 기반 브라우저 자동화**(승인 후 게시)
- 확인 필요: 네이버는 공식 글쓰기 API가 없어 **브라우저 자동화(계정 제재 리스크 최소화 설계)** 를 허용하는지?
  - 허용 안 하면 네이버는 반자동(초안 열어주고 사용자가 붙여넣기)으로 유지.

## 5. AI 모델

- **추천**: 멀티 프로바이더 라우터.
  - 기본: OpenAI 호환 API (원하면 로컬 Ollama도 연결 가능 — NOVIS CHAT과 동일한 방식)
  - 추가: Gemini / Claude / Venice 중 사용 가능한 것
  - 이미지: 카드·썸네일용 이미지 생성/편집 모델(키 있을 때)
- 필요한 것: 사용할 모델 API 키 (채팅에 노출하지 않고 `cloud-secrets`로 안전하게 입력 가능).
- 키가 없으면: 로컬 Ollama 또는 소량 무료 크레딧 모델로 먼저 개발·시연 가능.

## 6. 기술 스택·실행 위치

- **추천**: Next.js 16 + TypeScript + Tailwind v4, PostgreSQL + Drizzle + pg-boss, 워커(Node + Playwright).
- 실행:
  - 개발·초기 사용: Cloudroom 샌드박스 / 로컬
  - 24시간 예약 발행이 필요해지면: 웹+워커를 VPS/Fly.io 등에 배포하거나, 사용자 컴퓨터에서 상시 실행
- 대안: "내 컴퓨터에서 혼자"만 쓸 거면 SQLite로 더 가볍게.

## 7. 이름·브랜드

- 임시 이름: **NOVIS PROMO (키본 프로모)**
- 정식 이름이 있으면 알려줘. (홍보 회사 이름도 여기서 정하면 UI·리포트에 반영)

## 8. 첫 샘플 자료 (있으면 좋음)

- 실제 홍보할 상품/업종 1개: 상품명, 사진 몇 장, 설명·가격·후기, 홍보 목표
- 있으면 Phase 1 완성 직후 **실제 캠페인으로 바로 테스트**한다.

## 구현 확정 (Phase 1)

- **이름**: NOVIS PROMO
- **앱 위치**: `promo/apps/web` (저장소 루트 NOVIS CHAT과 독립, 포트 3210)
- **DB/실행**: SQLite(`better-sqlite3`) + Next.js 단일 앱 + `instrumentation.ts` 인프로세스 스케줄러(45초). 로컬 맥 배포 단순화를 우선했다.
- **발행 기본값**: 미리보기 발행(`/p/[id]`) + 시뮬레이션 지표. 실제 발행은 인스타·스레드 공식 API, 네이버 블로그·카페 브라우저 자동화(베타)로 계정 연결 시 활성화.
- **AI**: OpenAI 호환 프로바이더 + Claude 구독(Code CLI) + 템플릿 엔진 자동 폴백. 키·CLI가 없어도 6채널 검수 100점 초안 생성.

## 네이버 블로그 실제 발행 구현 (STEP 3)

- **세션 유지**: 네이버 `NID_AUT`/`NID_SES`는 세션 쿠키라서 브라우저를 닫으면 프로필만으로 사라진다. 로그인 직후 `context.storageState`를 `data/browser/naver-state.json`에 저장하고, 자동 발행 시 `launchPersistentContext` 후 `addCookies`로 주입한다. 로컬 로그인 창 헬퍼(`scripts/naver-login.mjs`)는 2.5초 간격으로 로그인 쿠키를 감지해 저장한다.
- **클라우드 로그인**: 클라우드 IP가 해외로 잡히면 ‘해외 로그인 차단’ 본인확인이 뜬다. `scripts/naver-auto-login.mjs`가 `NAVER_PASSWORD`로 로그인하고, 필요 시 `NAVER_PHONE`(등록 휴대전화, +82 기준 앞 0 제거)을 입력하며, 새 기기 등록(`#new.save`)까지 처리한다.
- **SmartEditor One 자동화**: 제목은 `.se-documentTitle .se-text-paragraph`, 본문은 `.se-section-text .se-text-paragraph`에 입력한다. 줄 단위 `insertText`는 이모지(`📷`)가 포함된 줄 뒤 텍스트가 누락되는 버그가 있어 **클립보드 붙여넣기**로 전체 본문을 한 번에 넣고 95% 이상 길이·앞뒤 문구를 검증한다. 이미지는 `.se-image-toolbar-button` → `filechooser`로 최대 3장 첨부한다. 임시저장 이어쓰기 팝업은 ‘취소’로 새 글을 시작하고, 발행은 상단 `.publish_btn__` → 모달 태그 입력 → `.confirm_btn__` 순서로 처리한다.
- **실패 처리**: 에디터/발행 실패 시 `data/media/naver-blog-<contentId>.png` 스크린샷과 오류를 발행 기록·활동 로그에 남긴다.
- **자동 발행 모드**: 네이버 블로그 계정을 `blog_id`로 연결한 뒤 `auto_mode=real`로 전환했다. 아직 계정·어댑터가 없는 채널(인스타·스레드·유튜브·SEO)은 기존처럼 미리보기로 폴백한다.

## 네이버 카페 실제 발행 구현 (STEP 4)

- **새 카페 글쓰기 화면**: `https://cafe.naver.com/ca-fe/cafes/<cafeId>/articles/write?menuId=<menuId>`를 사용한다. 에디터 로딩이 5~10초 이상 걸려 제목(`textarea.textarea_input`)·본문(`.se-section-text`)·이미지 버튼(`.se-image-toolbar-button`)이 모두 나타날 때까지 최대 25초 기다린다.
- **게시판 선택**: URL의 `menuId`만으로는 게시판이 자동 선택되지 않는다. 글쓰기 가능한 게시판 드롭다운(`button[aria-haspopup="true"]`)을 열어 **게시판 이름을 정확히 일치**하는 옵션을 클릭하고, 선택된 버튼 텍스트에 이름이 반영됐는지 검증한다. 따라서 계정 config에 `cafe_id`, `menu_id`, `menu_name` 3개가 모두 필요하다.
- **기본 안내문 제거**: 게시판을 선택하면 `신입회원 게시판입니다` 같은 기본 템플릿이 본문에 미리 들어간다. 본문 첫 문단 클릭 → `Ctrl+A` → `Backspace`로 지우고 다시 클릭한 뒤, 블로그와 동일하게 클립보드 붙여넣기 + 길이/앞뒤 문구 검증(실패 시 줄 단위 입력 폴백)으로 본문을 입력한다.
- **이미지·등록**: `.se-image-toolbar-button` → `filechooser`로 최대 3장을 첨부하고, `a[role="button"].BaseButton--skinGreen`(텍스트 `등록`)을 클릭한다. 성공하면 `/articles/write`에서 글 보기 URL로 리다이렉트되며, URL의 `articleid`를 `externalId`로 저장한다.
- **검증 우회**: 클라우드/헤드리스 환경에서 데스크톱 카페 글 보기 iframe은 `article.cafe.naver.com` 요청이 CORS/403으로 막혀 빈 화면이 될 수 있다. 이때 `https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/<cafeId>/articles/<articleId>?menuId=<menuId>`를 세션 쿠키+레퍼러와 함께 호출해 제목·본문(`contentHtml`)·이미지 수·템플릿 제거 여부를 검증했다. 실제 브라우저에서 글 보기 URL을 열면 정상 표시된다.
- **테스트 게시물 정리**: 어댑터 개발 중 만든 임시 글은 `POST https://apis.naver.com/cafe-web/cafe-mobile/ArticleDelete.json`(세션 쿠키, `cafeId`, `articleId`, `requestFrom=A`)로 삭제했다. 실제 발행 검증 글은 부산맘 카페 `신입-수다방`(menuId 716)에 게시했고 `articleid=1611472`로 확인했다.

