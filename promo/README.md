# KIBON PROMO — AI 홍보 마케팅 플랫폼 (설계 단계)

상품·자료 **하나**를 넣으면 네이버 블로그·카페·플레이스, 인스타그램, 유튜브, 구글 SEO까지
채널에 맞는 콘텐츠로 쪼개서 만들고, 배포하고, 성과를 학습해 다음 캠페인에 반영하는 웹 플랫폼.
여기에 **홍보대행사를 바로 운영할 수 있는 멀티 클라이언트·승인·리포트 기능**을 얹는다.

> 현재 상태: **구조·틀 확정 단계**. 아직 기능 구현 전이며, 확인 후 Phase 1부터 구축한다.
> 기존 `NOVIS CHAT` 앱(저장소 루트)은 건드리지 않고 `promo/` 아래 독립 앱으로 만든다.

## 핵심 루프

```
[상품·자료] → [Content DNA] → [키워드·기획] → [채널별 AI 콘텐츠] → [검수·승인] → [배포] → [성과 측정] → [승리 패턴 학습]
                                                                                          ↑                │
                                                                                          └── 다음 캠페인 ──┘
```

## 문서

- [01. 제품·시스템 구조](docs/01-architecture.md) — 모듈, 기술 스택, 배포, 설계 원칙
- [02. 채널 매트릭스](docs/02-channel-matrix.md) — 채널별 자동화 등급, 규격, API/로그인 조건
- [03. 알고리즘 플레이북](docs/03-algorithms.md) — 네이버·구글·인스타·유튜브 노출 원리와 Kibon 규칙, 학습 루프
- [04. 데이터 모델](docs/04-data-model.md) — ERD와 테이블 정의
- [05. 로드맵](docs/05-roadmap.md) — Phase 0~4, MVP 범위와 완료 기준
- [06. 결정 사항](docs/06-decisions.md) — 진행 전에 확인할 것과 추천안
- 구조도: [docs/diagrams/system.png](docs/diagrams/system.png)

## 저장소 구조 (목표)

```
promo/
├─ apps/
│  ├─ web/             Next.js 16 — 대시보드·스튜디오·승인·리포트 + API
│  └─ worker/          Node 워커 — 예약 발행, 브라우저 자동화(Playwright), 분석 수집
├─ packages/
│  ├─ core/            채널 정의, 도메인 타입, zod 스키마  ← 지금 스켈레톤 있음
│  ├─ db/              Drizzle 스키마·마이그레이션
│  ├─ ai/              프롬프트, 모델 라우터, 생성기, 검수 에이전트
│  └─ connectors/      채널 어댑터 (api / browser / export)
└─ docs/               설계 문서
```
