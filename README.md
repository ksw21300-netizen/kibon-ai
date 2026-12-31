# Kibon Chat

Ollama · MLX · DeepSeek · Qwen 등 **OpenAI 호환 모델과 대화하는 로컬 웹앱**입니다.
ChatGPT처럼 쓰지만 대화는 내 컴퓨터의 SQLite(`data/chat.db`)에만 저장됩니다.

## 기능

- **스트리밍 대화** · 사고 과정 표시·저장 · 중지 · **다시 생성** · **메시지 수정** · **Markdown 내보내기**
- **빈 답변 자동 해결**: 추론 모델이 생각만 하다 토큰을 다 쓰면 Ollama `think:false`로 한 번 더 시도
- **마크다운 + 코드 하이라이트 + 코드 복사 + 수식(KaTeX)**
- **기본 모델 `qwen4-hermes:latest`** (도구·추론·55.5B) — 이미지가 없는 모델도 `qwen3-vl:8b` 이미지 도우미가 사진을 읽어 설명해 주므로 사진 질문·보정이 그대로 동작
- **첨부파일**: txt/md/csv/코드, PDF, Word(docx), 이미지(비전) — `qwen3-vl:8b` 직접 인식 + 텍스트 모델용 이미지 브리지
- **사진 보정(이미지 편집)**: `edit_image` 도구 — Pillow 필터 프리셋(터프·드라마틱·흑백 등) 기본, 옵션으로 로컬 이미지 모델(`/images/edits`) + 실패 시 필터 자동 대체. `qwen4-hermes`에서도 이미지 도우미와 함께 동작
- **도구 사용**: 시간, 계산기, 프로젝트 파일 읽기/목록, 사진 보정 (최대 5단계 · 중복 호출 방지 · 마지막 단계 도구 끄기)
- **지식창고(RAG)**: `knowledge/` 폴더 색인 → 관련 내용 인용, 출처 표시 (OpenAI 호환 임베딩: Ollama·Qwen/DashScope 등)
- **대화 검색(⌘K)** · 제목 자동 생성 · 이름 변경
- **프롬프트 라이브러리** (빠른 작업 + 내 저장 프롬프트)
- **플러그인 (로컬 MCP)**: 입력창의 **플러그인** 버튼에서 로컬 stdio MCP 서버를 추가·켜기·끄기·삭제합니다. 켠 서버의 도구가 모든 모델의 도구 목록에 자동으로 추가됩니다 (`<플러그인>__<도구>` 이름)
- **스킬 (SKILL.md)**: 입력창의 **스킬** 버튼에서 프로젝트 `skills/`·`~/.agents/skills`·`~/.claude/skills`·`~/.codex/skills`·Hermes 프로필 스킬·Cloudroom 전역 스킬을 찾아 켭니다. 선택한 스킬 지침이 다음 메시지부터 모든 모델의 시스템 프롬프트(또는 Hermes 추가 지침)에 들어갑니다
- **루프 (예약 자동 실행)**: 입력창의 **루프** 버튼에서 "N분마다" 또는 "매일 HH:MM(한국 시간)"으로 프롬프트를 예약합니다. **지금 실행**도 가능하고, 결과는 `루프: 이름` 대화로 저장됩니다. 자동 실행은 Kibon Chat 서버가 켜져 있는 동안 동작합니다
- **비교 모드** (두 모델에 같은 질문을 동시에 · 이미지 인식은 모델별로 적용)
- **Claude 구독 연동**: 컴퓨터에 설치·로그인된 **Claude Code CLI**의 Claude Pro/Max 구독을 그대로 사용합니다. 모델 선택의 `Claude 구독 (Claude Code)` 그룹에서 Claude Sonnet·Opus·Haiku를 고르면 스트리밍, 사고 과정, 이미지 인식, 도구(사진 보정 포함), 제목 자동 생성까지 모두 구독으로 동작합니다 (API 키 불필요, `claude auth login` 필요)
- **ChatGPT Codex 연동**: 컴퓨터에 설치·로그인된 **Codex CLI**(`codex login`)의 ChatGPT 계정을 그대로 사용합니다. 모델 선택의 `ChatGPT Codex (Codex CLI)` 그룹에서 Codex GPT 모델을 고르면 스트리밍, 사고 과정, 이미지 인식, 도구(사진 보정 포함), 제목 자동 생성까지 ChatGPT 계정으로 동작합니다 (API 키 불필요, `codex login status`로 확인)
- **Hermes Agent 연동 (A안)**: 이 컴퓨터의 **Hermes Agent CLI** 활성 프로필을 그대로 사용합니다. 모델 선택의 `Hermes Agent (로컬 에이전트)` 그룹에서 **Hermes Agent**를 고르면 Slack에서 지시하듯 작업을 보내고, Hermes의 SOUL·스킬·메모리·터미널/브라우저/웹 도구가 실행한 과정(도구 배지)과 스트리밍 결과를 이 대화로 받습니다. 대화는 Hermes 세션과 이어지고(`--resume`), 수정·다시 생성·모델 전환 시 전체 대화로 새 Hermes 세션을 시작합니다. Hermes가 자체적으로 쓰는 모델/프로바이더/구독을 그대로 따르므로 Kibon의 API 키는 필요 없습니다 (`hermes status`로 확인)
- **모델 관리** (Ollama 모델 받기 진행률 · 삭제) · 컨텍스트/토큰/keep_alive 설정
- **토큰·속도(tok/s) 표시**, 테마(시스템/밝게/어둡게), 모바일 레이아웃
- 프리셋: Ollama, MLX, DeepSeek, Qwen

## 스택

- Next.js 16 (App Router, Turbopack) + TypeScript + Tailwind CSS v4
- SQLite + Drizzle ORM (`better-sqlite3`)
- zustand (브라우저 설정 저장) · openai SDK · react-markdown (+ gfm, math, highlight)
- vitest (단위 테스트) · Playwright (E2E, 시스템 Chrome 사용)

## 빠른 시작

가장 쉬운 방법: **`start.command` 더블클릭** → 브라우저가 자동으로 열립니다. 종료는 **`stop.command`**.

개발용:

```bash
npm run dev     # http://localhost:3000 (Ollama 실행 필요)
```

```bash
npm run setup:python             # 사진 보정(Pillow) 최초 1회
npm run build && npm run start   # 프로덕션 실행
npm test                         # vitest 단위·API 테스트 (임시 DB + 가짜 서버)
npm run e2e                      # 빌드 + Playwright UI 테스트 (포트 3100)
npm run typecheck && npm run lint
```

## 문서

자세한 사용법·설정·폴더 구조·문제 해결은 [설명서.md](설명서.md)를 보세요.

![첫 화면](docs/images/home.png)
