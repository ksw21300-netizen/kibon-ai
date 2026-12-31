# 04. 데이터 모델

PostgreSQL + Drizzle + pgvector 기준. 모든 도메인 테이블은 `workspace_id`로 격리한다(멀티테넌시).

## ERD

```mermaid
erDiagram
    WORKSPACE ||--o{ MEMBERSHIP : has
    USER ||--o{ MEMBERSHIP : joins
    WORKSPACE ||--o{ CLIENT : serves
    CLIENT ||--o{ BRAND_VOICE : defines
    CLIENT ||--o{ ASSET : owns
    ASSET ||--o{ ASSET_FILE : contains
    ASSET ||--o{ CONTENT_DNA : versions
    CLIENT ||--o{ KEYWORD : tracks
    CLIENT ||--o{ CAMPAIGN : runs
    CAMPAIGN ||--o{ PLAN_ITEM : plans
    PLAN_ITEM ||--o{ CONTENT_ITEM : produces
    ASSET ||--o{ CONTENT_ITEM : grounds
    CONTENT_ITEM ||--o{ REVIEW_EVENT : reviewed
    CONTENT_ITEM ||--o{ PUBLICATION : publishes
    CHANNEL_ACCOUNT ||--o{ PUBLICATION : posts
    CLIENT ||--o{ CHANNEL_ACCOUNT : connects
    PUBLICATION ||--o{ METRIC_SNAPSHOT : measures
    KEYWORD ||--o{ KEYWORD_RANK : ranks
    WORKSPACE ||--o{ CREDIT_LEDGER : bills
```

## 테이블 정의 (핵심)

### 멀티테넌시·사용자
| 테이블 | 주요 필드 | 비고 |
|--------|-----------|------|
| `workspace` | id, name, plan, created_at | 대행사 또는 단일 브랜드 |
| `user` | id, email, name, auth_provider_id | |
| `membership` | workspace_id, user_id, role | role: owner/manager/writer/client_viewer |
| `client` | id, workspace_id, name, industry, region, website, description | 고객사(브랜드) |
| `brand_voice` | id, client_id, tone, persona, avoid_words[], sample_texts[], cta_style | 브랜드 말투 |

### 자산·Content DNA
| 테이블 | 주요 필드 | 비고 |
|--------|-----------|------|
| `asset` | id, client_id, type(product/service/place/person), name, price, description, links jsonb, status | 홍보 대상 |
| `asset_file` | id, asset_id, kind(image/video/doc), storage_key, mime, width, height, caption, tags[], embedding vector | 사진·자료 |
| `content_dna` | id, asset_id, version, facts jsonb, usps[], keywords[], forbidden_claims[], target_audience, proof_points[], raw_summary | **생성의 유일한 사실 근거** |
| `asset_faq` | id, asset_id, question, answer | Q&A·후기 마이닝 |

### 키워드
| 테이블 | 주요 필드 | 비고 |
|--------|-----------|------|
| `keyword` | id, client_id, keyword, cluster, intent(info/commercial/local/transactional), source(naver/google/manual), volume, difficulty | |
| `keyword_rank` | id, keyword_id, channel, device, position, checked_at | 일별 순위 스냅샷 |

### 캠페인·콘텐츠
| 테이블 | 주요 필드 | 비고 |
|--------|-----------|------|
| `campaign` | id, client_id, title, objective(awareness/leads/sales/reviews), start_at, end_at, budget, status | |
| `plan_item` | id, campaign_id, day, channel, format, angle, target_keyword_id, intent, cta, status | 발행 캘린더 |
| `content_item` | id, plan_item_id, asset_id, dna_version, channel, format, title, body, hashtags[], meta jsonb, media_refs[], variant_group, prompt_version, status, score | 채널별 산출물 |
| `review_event` | id, content_item_id, actor(ai/user), type(fact/compliance/channel/quality/comment), result(pass/warn/fail), detail jsonb, created_at | 검수 이력 |
| `channel_account` | id, client_id, channel, handle, credentials_encrypted, session_ref, status, last_checked_at | 계정 연결 |
| `publication` | id, content_item_id, channel_account_id, scheduled_at, published_at, external_id, external_url, status, error, idempotency_key | 발행 1건 |
| `metric_snapshot` | id, publication_id, captured_at, views, impressions, likes, saves, shares, comments, clicks, conversions, watch_time, rank | 성과 스냅샷 |
| `winning_pattern` | id, channel, dimension(title/hook/length/time/cta/hashtag), value, score, sample_size, updated_at | 학습 결과 |
| `experiment` | id, campaign_id, hypothesis, variant_a, variant_b, metric, result jsonb, status | A/B |

### 운영·과금
| 테이블 | 주요 필드 | 비고 |
|--------|-----------|------|
| `template` | id, channel, name, structure jsonb, is_system | 채널 템플릿 |
| `prompt_version` | id, channel, version, system_prompt, rules jsonb, active | 프롬프트 이력 |
| `credit_ledger` | id, workspace_id, delta, reason, ref_id, created_at | 크레딧 원장 |
| `audit_log` | id, workspace_id, user_id, action, target, detail jsonb | 승인·발행·수정 이력 |
| `report` | id, client_id, period, data jsonb, storage_key, shared_token | 클라이언트 리포트 |

## 상태머신 (`content_item.status`)

```
draft → ai_review → (수정 요청 → draft) → needs_approval → approved → scheduled → publishing → published
                                                                                        ↘ failed → (재시도/수정)
```

- `ai_review`: Reviewer 4종 자동 실행. fail 있으면 승인 요청 전에 수정 필요.
- `approved` → `publication` 생성. 발행은 승인 이벤트가 있어야만 가능.
- `published` 후 `metric_snapshot` 수집 시작.
- 모든 상태 변경은 `audit_log`에 기록.

## 규칙

- 금액·수치·효능 주장은 `content_dna.facts`에 있는 것만 허용(문자열 매칭 + 임베딩 근거 검증).
- `content_dna`는 버전 불변. 수정 시 새 버전 생성 → 기존 콘텐츠와의 연결 유지.
- 사진·영상은 `storage_key`만 DB에 저장, 원본은 오브젝트 스토리지.
- 채널 자격증명(토큰·세션)은 애플리케이션 키로 암호화. 세션 파일은 워커 디스크에만 존재.
- 모든 테이블 soft delete(`archived_at`)로 실수 복구 가능.
