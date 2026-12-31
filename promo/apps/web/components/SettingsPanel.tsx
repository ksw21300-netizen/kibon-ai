"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, KeyRound, Loader2, Save, Sparkles, Wifi } from "lucide-react";
import { CHANNEL_SPECS, PRIMARY_CHANNELS } from "@/lib/channels";
import type { ChannelAccount, ChannelId } from "@/lib/types";

interface Preset {
  provider: string;
  label: string;
  baseUrl: string;
  model: string;
  envKey: string;
  strength: string;
  recommendedFor: string;
}

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) || `요청 실패 (${res.status})`);
  return data;
}

const CHANNEL_FIELDS: Record<ChannelId, { key: string; label: string; placeholder: string; secret?: boolean }[]> = {
  "naver-blog": [{ key: "blog_id", label: "네이버 블로그 아이디", placeholder: "예: cheonggyul_haru (blog.naver.com/아이디)" }],
  "naver-cafe": [
    { key: "cafe_id", label: "카페 ID (URL의 숫자)", placeholder: "예: 12345678" },
    { key: "menu_id", label: "게시판 menuId", placeholder: "예: 716" },
    { key: "menu_name", label: "게시판 이름", placeholder: "예: 신입-수다방 (글쓰기 화면의 게시판 이름 그대로)" },
  ],
  instagram: [
    { key: "ig_user_id", label: "Instagram 비즈니스 계정 ID", placeholder: "숫자 ID" },
    { key: "access_token", label: "장기 액세스 토큰", placeholder: "EAAG...", secret: true },
    { key: "graph_version", label: "Graph API 버전 (선택)", placeholder: "v21.0" },
  ],
  threads: [
    { key: "threads_user_id", label: "Threads 사용자 ID", placeholder: "숫자 ID" },
    { key: "access_token", label: "Threads 액세스 토큰", placeholder: "토큰", secret: true },
  ],
  youtube: [],
  "google-seo": [],
};

const CHANNEL_HELP: Record<ChannelId, string> = {
  "naver-blog": "공개 글쓰기 API가 없어 로그인 세션 기반 브라우저 자동화(베타)로 게시합니다. 먼저 ‘네이버 로그인 창 열기’로 한 번 로그인하세요. 실패 시 스크린샷과 함께 오류가 기록되고, 복사·ZIP 내보내기로 언제든 폴백할 수 있습니다.",
  "naver-cafe": "카페 ID, 게시판 menuId, 게시판 이름이 필요합니다. 새 카페 글쓰기 화면에서 게시판을 이름으로 선택하고 기본 안내문을 지운 뒤 제목·본문·이미지를 입력해 등록합니다. 카페 규칙(홍보 게시판·제목 양식)을 확인하고 사용하세요. 브라우저 자동화(베타)입니다.",
  instagram: "Meta 개발자 앱에서 Instagram Graph API 권한이 있는 비즈니스 계정 ID와 장기 토큰을 발급받아 입력하세요. 공개 URL(아래 자동화 설정)이 있어야 이미지를 게시할 수 있습니다.",
  threads: "Threads API 사용자 ID와 토큰을 입력하세요. 텍스트/이미지 게시를 지원합니다.",
  youtube: "현재는 제목 3안·썸네일 문구·설명·챕터·대본·썸네일 이미지를 자동 생성합니다. 실제 영상 업로드는 MP4 파일이 필요해 2단계에서 붙입니다.",
  "google-seo": "SEO 아티클·메타·JSON-LD·OG 이미지를 생성합니다. 워드프레스/랜딩에 게시하거나 ZIP으로 내보내세요. Search Console 연동은 Phase 3.",
};

export default function SettingsPanel({
  presets,
  ai,
  accounts,
  settings,
  claudeCli,
}: {
  presets: Preset[];
  ai: { provider: string; baseUrl: string; model: string; hasKey: boolean; keyHint: string; label: string };
  accounts: Record<string, ChannelAccount>;
  settings: { auto_mode: string; public_base_url: string; auto_use_ai: string };
  claudeCli?: { installed: boolean; loggedIn: boolean; plan?: string; version?: string };
}) {
  const router = useRouter();

  /* ---- AI ---- */
  const initialPreset = presets.find((p) => p.provider === ai.provider) ?? presets[0];
  const [provider, setProvider] = useState(ai.provider || initialPreset.provider);
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl || initialPreset.baseUrl);
  const [model, setModel] = useState(ai.model || initialPreset.model);
  const [apiKey, setApiKey] = useState("");
  const [aiBusy, setAiBusy] = useState("");
  const [aiMsg, setAiMsg] = useState("");
  const [aiErr, setAiErr] = useState("");

  function choosePreset(p: Preset) {
    setProvider(p.provider);
    setBaseUrl(p.baseUrl);
    setModel(p.provider === "claude-cli" ? "sonnet" : p.model);
    setAiMsg("");
    setAiErr("");
  }

  const isCli = provider === "claude-cli";

  async function saveAi() {
    setAiBusy("save");
    setAiMsg("");
    setAiErr("");
    try {
      const payload: Record<string, string> = {
        ai_provider: provider,
        ai_base_url: isCli ? "" : baseUrl,
        ai_model: isCli ? model || "sonnet" : model,
      };
      if (isCli) payload.ai_api_key = "";
      else if (apiKey.trim()) payload.ai_api_key = apiKey.trim();
      if (provider === "ollama" && !apiKey.trim()) payload.ai_api_key = "local";
      await api("/api/settings", "POST", { settings: payload });
      setApiKey("");
      setAiMsg("AI 설정을 저장했습니다. 이제 콘텐츠 생성·기획에 적용됩니다.");
      router.refresh();
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy("");
    }
  }

  async function testAi() {
    setAiBusy("test");
    setAiMsg("");
    setAiErr("");
    try {
      const data = await api("/api/settings/test-ai", "POST", {
        provider,
        baseUrl: isCli ? undefined : baseUrl,
        model: isCli ? model || "sonnet" : model,
        apiKey: isCli ? undefined : apiKey.trim() || (provider === "ollama" ? "local" : undefined),
      });
      const result = data as unknown as { ok?: boolean; latencyMs?: number; error?: string; reply?: string };
      if (result.ok) {
        setAiMsg(`연결 성공! ${result.latencyMs}ms · 응답: ${result.reply || "OK"}`);
      } else {
        setAiErr(`연결 실패: ${result.error}`);
      }
      router.refresh();
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy("");
    }
  }

  /* ---- accounts ---- */
  const [accState, setAccState] = useState<Record<string, { handle: string; status: string; config: Record<string, string> }>>(
    () => {
      const out: Record<string, { handle: string; status: string; config: Record<string, string> }> = {};
      for (const ch of PRIMARY_CHANNELS) {
        const a = accounts[ch];
        out[ch] = { handle: a?.handle ?? "", status: a?.status ?? "demo", config: { ...(a?.config ?? {}) } };
      }
      return out;
    },
  );
  const [accBusy, setAccBusy] = useState("");
  const [accMsg, setAccMsg] = useState("");
  const [accErr, setAccErr] = useState("");
  const [loginMsg, setLoginMsg] = useState("");

  async function saveAccount(ch: ChannelId) {
    setAccBusy(ch);
    setAccMsg("");
    setAccErr("");
    try {
      const st = accState[ch];
      await api("/api/accounts", "POST", { channel: ch, handle: st.handle, status: st.status, config: st.config });
      setAccMsg(`${CHANNEL_SPECS[ch].name} 계정 설정을 저장했습니다.`);
      router.refresh();
    } catch (e) {
      setAccErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAccBusy("");
    }
  }

  async function openNaverLogin() {
    setLoginMsg("");
    try {
      const data = await api("/api/naver/login", "POST", {});
      setLoginMsg((data.message as string) || "브라우저를 실행했습니다.");
    } catch (e) {
      setLoginMsg(e instanceof Error ? e.message : String(e));
    }
  }

  /* ---- automation extras ---- */
  const [autoMode, setAutoMode] = useState(settings.auto_mode === "real" ? "real" : "preview");
  const [publicBase, setPublicBase] = useState(settings.public_base_url || "");
  const [autoUseAi, setAutoUseAi] = useState(settings.auto_use_ai !== "false");
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoMsg2, setAutoMsg2] = useState("");

  async function saveAuto() {
    setAutoBusy(true);
    setAutoMsg2("");
    try {
      await api("/api/settings", "POST", {
        settings: {
          public_base_url: publicBase.trim(),
          auto_mode: autoMode,
          auto_use_ai: autoUseAi ? "true" : "false",
        },
      });
      setAutoMsg2("저장되었습니다.");
      router.refresh();
    } catch (e) {
      setAutoMsg2(e instanceof Error ? e.message : String(e));
    } finally {
      setAutoBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* AI 모델 */}
      <section className="card p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="section-title flex items-center gap-2">
              <Sparkles size={16} className="text-accent" /> AI 모델
            </div>
            <div className="mt-1 text-xs leading-relaxed text-muted">
              현재: <b className="text-ink">{ai.label}</b>. OpenAI 호환 API(Claude·Gemini·Solar·OpenAI·Venice·Ollama)와
              <b className="text-ink"> Claude 구독(Code CLI)</b>을 지원합니다. 키·CLI가 없으면 내장 템플릿 엔진으로도 100점 품질의 초안이 나옵니다.
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
              isCli
                ? ai.provider === "claude-cli"
                  ? "bg-[#e2f7f3] text-ok"
                  : "bg-[#fef3e2] text-warn"
                : ai.hasKey
                  ? "bg-[#e2f7f3] text-ok"
                  : "bg-[#fef3e2] text-warn"
            }`}
          >
            {isCli
              ? ai.provider === "claude-cli"
                ? "Claude CLI 연결됨"
                : claudeCli?.loggedIn
                  ? "CLI 로그인됨 · 저장 필요"
                  : "CLI 로그인 필요"
              : ai.hasKey
                ? `키 연결됨 ${ai.keyHint}`
                : "키 미설정 · 템플릿 엔진"}
          </span>
        </div>

        <div className="mt-4 rounded-xl border border-[#f5d6c8] bg-accent-soft/70 p-4">
          <div className="text-[12px] font-extrabold text-accent">NOVIS PROMO 추천 조합</div>
          <div className="mt-2 grid gap-2 text-[12px] leading-relaxed text-[#5a463d] md:grid-cols-3">
            <div>
              <b className="text-ink">① 품질 최우선</b>
              <br />
              Claude Sonnet (최종 카피·롱폼) + Gemini 2.5 Flash (초안·이미지)
            </div>
            <div>
              <b className="text-ink">② 가성비 대량 생산</b>
              <br />
              Upstage Solar Pro 2 (한국어 특화·저렴) + Gemini 2.5 Flash
            </div>
            <div>
              <b className="text-ink">③ 무료·로컬</b>
              <br />
              Claude 구독(Code CLI) 로그인 또는 Ollama (qwen4-hermes 등)
            </div>
          </div>
          <div className="mt-2 text-[11.5px] text-[#7a6258]">
            모델 라우팅 전략: 대량 초안은 저비용 모델, 최종 윤문·고난도 카피는 고성능 모델, 검수·요약은 경량 모델이 이상적입니다. 지금은 한 개 모델을 지정해 모든 생성에 쓰고, 실패하면 템플릿 엔진으로 자동 폴백합니다.
          </div>
        </div>

        <div className="mt-4 grid gap-2.5 md:grid-cols-3">
          {presets.map((p) => {
            const active = provider === p.provider;
            return (
              <button
                type="button"
                key={p.provider}
                onClick={() => choosePreset(p)}
                className={`rounded-xl border p-3 text-left transition ${
                  active ? "border-accent bg-accent-soft/60 ring-1 ring-accent/30" : "border-line bg-surface hover:border-ink/30"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-extrabold">{p.label}</span>
                  {active && <Check size={14} className="text-accent" />}
                </div>
                <div className="mt-1 text-[11.5px] font-bold text-muted">{p.model}</div>
                <div className="mt-1.5 text-[11.5px] leading-relaxed text-[#4b463f]">{p.strength}</div>
                <div className="mt-1 text-[11px] text-muted">→ {p.recommendedFor}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <label className="label">프로바이더</label>
            <select className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
              {presets.map((p) => (
                <option key={p.provider} value={p.provider}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom (OpenAI 호환)</option>
            </select>
          </div>
          <div>
            <label className="label">모델 {isCli && <span className="font-semibold text-muted">(Claude 구독 모델)</span>}</label>
            {isCli ? (
              <select className="input" value={["sonnet", "opus", "haiku"].includes(model) ? model : "sonnet"} onChange={(e) => setModel(e.target.value)}>
                <option value="sonnet">sonnet — Claude Sonnet (품질·속도 균형, 추천)</option>
                <option value="opus">opus — Claude Opus (최고 품질, 느림·한도 소모 큼)</option>
                <option value="haiku">haiku — Claude Haiku (빠름·가벼움)</option>
              </select>
            ) : (
              <input className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="예: claude-sonnet-4-5" />
            )}
          </div>
          {!isCli && (
            <>
              <div>
                <label className="label">Base URL / 엔드포인트</label>
                <input className="input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
              </div>
              <div>
                <label className="label">
                  API 키 {ai.hasKey ? <span className="font-semibold text-ok">(저장됨 {ai.keyHint} · 변경 시에만 입력)</span> : ""}
                </label>
                <input
                  type="password"
                  className="input"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={ai.hasKey ? "•••••••• (비워두면 유지)" : "API 키를 입력하세요"}
                />
              </div>
            </>
          )}
        </div>
        {isCli && (
          <div className="mt-4 rounded-xl border border-line bg-surface2/60 p-4 text-[12px] leading-relaxed">
            <div className="text-[12px] font-extrabold">Claude Code CLI 상태 (API 키 불필요)</div>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              <div>
                <span className="text-muted">CLI 설치: </span>
                <b className={claudeCli?.installed ? "text-ok" : "text-danger"}>
                  {claudeCli?.installed ? `됨${claudeCli.version ? ` (${claudeCli.version})` : ""}` : "안 됨"}
                </b>
              </div>
              <div>
                <span className="text-muted">구독 로그인: </span>
                <b className={claudeCli?.loggedIn ? "text-ok" : "text-warn"}>
                  {claudeCli?.loggedIn ? `됨${claudeCli.plan ? ` (${claudeCli.plan})` : ""}` : "로그인 필요"}
                </b>
              </div>
            </div>
            <div className="mt-2 text-muted">
              Claude Pro/Max 구독은 API 키와 별개입니다. 이 컴퓨터의 터미널에서 <code className="rounded bg-surface px-1 py-0.5 text-[11px]">claude auth login</code>을 한 번 실행해 로그인한 뒤
              <b className="text-ink"> 연결 테스트</b>를 누르면 실제 호출로 확인합니다. Anthropic API 종량제 결제는 들지 않고 구독 한도를 사용합니다.
            </div>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={saveAi} disabled={!!aiBusy}>
            {aiBusy === "save" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} AI 설정 저장
          </button>
          <button type="button" className="btn btn-outline" onClick={testAi} disabled={!!aiBusy}>
            {aiBusy === "test" ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />} 연결 테스트
          </button>
          <span className="text-[11.5px] text-muted">
            <KeyRound size={12} className="mr-1 inline" />
            키는 로컬 DB(data/)에만 저장됩니다. 환경변수(ANTHROPIC_API_KEY 등)도 자동 인식합니다.
          </span>
        </div>
        {aiMsg && <div className="mt-3 rounded-lg bg-[#e2f7f3] px-3 py-2 text-sm font-semibold text-ok">{aiMsg}</div>}
        {aiErr && <div className="mt-3 rounded-lg bg-[#fdeaea] px-3 py-2 text-sm font-semibold text-danger">{aiErr}</div>}
      </section>

      {/* 채널 계정 */}
      <section className="card p-5 md:p-6">
        <div className="section-title">채널 계정 연결</div>
        <div className="mt-1 text-xs leading-relaxed text-muted">
          계정을 연결하지 않아도 미리보기 발행·내보내기로 모든 기능을 쓸 수 있습니다. 연결하면 실제 채널 자동 게시를 시도합니다.
        </div>
        {accMsg && <div className="mt-3 rounded-lg bg-[#e2f7f3] px-3 py-2 text-sm font-semibold text-ok">{accMsg}</div>}
        {accErr && <div className="mt-3 rounded-lg bg-[#fdeaea] px-3 py-2 text-sm font-semibold text-danger">{accErr}</div>}
        <div className="mt-4 space-y-4">
          {PRIMARY_CHANNELS.map((ch) => {
            const spec = CHANNEL_SPECS[ch];
            const st = accState[ch];
            const fields = CHANNEL_FIELDS[ch];
            return (
              <div key={ch} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="chan-chip" style={{ background: spec.soft, color: spec.color }}>
                        {spec.name}
                      </span>
                      <span className="rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-bold text-muted">
                        {spec.tier === "api" ? "A · 공식 API" : spec.tier === "browser" ? "B · 브라우저 세션" : "C · 내보내기"}
                      </span>
                    </div>
                    <div className="mt-2 max-w-3xl text-[12px] leading-relaxed text-muted">{CHANNEL_HELP[ch]}</div>
                  </div>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="label">표시 이름 / 핸들</label>
                    <input
                      className="input"
                      value={st.handle}
                      onChange={(e) =>
                        setAccState((prev) => ({ ...prev, [ch]: { ...prev[ch], handle: e.target.value } }))
                      }
                      placeholder={ch === "google-seo" ? "예: cheonggyul-haru.com" : "예: @cheonggyul_haru"}
                    />
                  </div>
                  {fields.map((f) => (
                    <div key={f.key}>
                      <label className="label">{f.label}</label>
                      <input
                        type={f.secret ? "password" : "text"}
                        className="input"
                        value={st.config[f.key] ?? ""}
                        onChange={(e) =>
                          setAccState((prev) => ({
                            ...prev,
                            [ch]: { ...prev[ch], config: { ...prev[ch].config, [f.key]: e.target.value } },
                          }))
                        }
                        placeholder={f.placeholder}
                      />
                    </div>
                  ))}
                  <div>
                    <label className="label">상태</label>
                    <select
                      className="input"
                      value={st.status}
                      onChange={(e) => setAccState((prev) => ({ ...prev, [ch]: { ...prev[ch], status: e.target.value } }))}
                    >
                      <option value="demo">미리보기 모드</option>
                      <option value="connected">연결됨 (실제 발행)</option>
                      <option value="needs_login">로그인 필요</option>
                    </select>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-dark btn-sm" onClick={() => saveAccount(ch)} disabled={!!accBusy}>
                    {accBusy === ch ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} 계정 저장
                  </button>
                  {ch === "naver-blog" && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={openNaverLogin}>
                      <ExternalLink size={13} /> 네이버 로그인 창 열기
                    </button>
                  )}
                  {ch === "naver-cafe" && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={openNaverLogin}>
                      <ExternalLink size={13} /> 네이버 로그인 창 열기
                    </button>
                  )}
                  {ch === "naver-blog" && loginMsg && (
                    <span className="text-[11.5px] font-semibold text-muted">{loginMsg}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 자동화/공개 URL */}
      <section className="card p-5 md:p-6">
        <div className="section-title">자동 운영 · 공개 URL</div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div>
            <label className="label">기본 발행 방식</label>
            <select className="input" value={autoMode} onChange={(e) => setAutoMode(e.target.value)}>
              <option value="preview">미리보기 발행</option>
              <option value="real">실제 채널 발행 (연결된 경우)</option>
            </select>
          </div>
          <div>
            <label className="label">공개 Base URL (Meta API 이미지용)</label>
            <input
              className="input"
              value={publicBase}
              onChange={(e) => setPublicBase(e.target.value)}
              placeholder="예: https://promo.example.com"
            />
          </div>
          <div>
            <label className="label">자동 생성에 AI 사용</label>
            <select className="input" value={autoUseAi ? "true" : "false"} onChange={(e) => setAutoUseAi(e.target.value === "true")}>
              <option value="true">AI 모델 (설정된 경우)</option>
              <option value="false">템플릿 엔진만</option>
            </select>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" className="btn btn-dark btn-sm" onClick={saveAuto} disabled={autoBusy}>
            {autoBusy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} 저장
          </button>
          {autoMsg2 && <span className="text-[12px] font-semibold text-ok">{autoMsg2}</span>}
        </div>
      </section>
    </div>
  );
}
