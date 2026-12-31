import fs from "node:fs";
import path from "node:path";
import { BROWSER_DIR, MEDIA_DIR } from "./db";
import type { Asset, ChannelAccount, ContentItem } from "./types";

export interface AdapterResult {
  ok: boolean;
  externalUrl?: string;
  externalId?: string;
  error?: string;
}

function absoluteUrl(url: string, publicBaseUrl: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const base = publicBaseUrl.replace(/\/+$/, "");
  if (!base) {
    throw new Error("공개 URL(Public Base URL)이 설정되지 않았습니다. 설정 → 채널 계정에서 입력하세요.");
  }
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
}

function captionOf(content: ContentItem): string {
  const tags = content.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  return `${content.title}\n\n${content.body}${tags ? `\n\n${tags}` : ""}`;
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string };
    if (typeof json.error === "string") return json.error;
    if (json.error?.message) return json.error.message;
  } catch {
    /* ignore */
  }
  return `${res.status} ${text.slice(0, 200)}`;
}

/* ---------------- Instagram Graph API ---------------- */

export async function publishInstagram(
  content: ContentItem,
  account: ChannelAccount,
  publicBaseUrl: string,
): Promise<AdapterResult> {
  const userId = account.config.ig_user_id?.trim();
  const token = account.config.access_token?.trim();
  const version = account.config.graph_version?.trim() || "v21.0";
  if (!userId || !token) {
    return { ok: false, error: "Instagram: ig_user_id 또는 access_token이 없습니다." };
  }
  if (!content.images.length) {
    return { ok: false, error: "Instagram: 게시할 이미지가 없습니다." };
  }
  const imageUrl = absoluteUrl(content.images[0], publicBaseUrl);
  const base = `https://graph.facebook.com/${version}`;

  const createRes = await fetch(`${base}/${userId}/media`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      image_url: imageUrl,
      caption: captionOf(content),
      access_token: token,
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!createRes.ok) return { ok: false, error: `Instagram 컨테이너 생성 실패: ${await readError(createRes)}` };
  const createData = (await createRes.json()) as { id?: string };
  if (!createData.id) return { ok: false, error: "Instagram: media id를 받지 못했습니다." };

  const publishRes = await fetch(`${base}/${userId}/media_publish`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ creation_id: createData.id, access_token: token }),
    signal: AbortSignal.timeout(30000),
  });
  if (!publishRes.ok) return { ok: false, error: `Instagram 발행 실패: ${await readError(publishRes)}` };
  const publishData = (await publishRes.json()) as { id?: string };
  let permalink: string | undefined;
  if (publishData.id) {
    try {
      const permRes = await fetch(
        `${base}/${publishData.id}?fields=permalink&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(15000) },
      );
      if (permRes.ok) {
        const d = (await permRes.json()) as { permalink?: string };
        permalink = d.permalink;
      }
    } catch {
      /* permalink is optional */
    }
  }
  return { ok: true, externalId: publishData.id, externalUrl: permalink };
}

/* ---------------- Threads API ---------------- */

export async function publishThreads(
  content: ContentItem,
  account: ChannelAccount,
  publicBaseUrl: string,
): Promise<AdapterResult> {
  const userId = account.config.threads_user_id?.trim();
  const token = account.config.access_token?.trim();
  if (!userId || !token) {
    return { ok: false, error: "Threads: threads_user_id 또는 access_token이 없습니다." };
  }
  const base = "https://graph.threads.net/v1.0";
  const params = new URLSearchParams({
    text: captionOf(content).slice(0, 500),
    access_token: token,
  });
  try {
    if (content.images.length) {
      params.set("media_type", "IMAGE");
      params.set("image_url", absoluteUrl(content.images[0], publicBaseUrl));
    } else {
      params.set("media_type", "TEXT");
    }
  } catch (e) {
    if (content.images.length) {
      params.set("media_type", "TEXT");
      params.delete("image_url");
    } else {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  const createRes = await fetch(`${base}/${userId}/threads`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: params,
    signal: AbortSignal.timeout(30000),
  });
  if (!createRes.ok) return { ok: false, error: `Threads 컨테이너 생성 실패: ${await readError(createRes)}` };
  const createData = (await createRes.json()) as { id?: string };
  if (!createData.id) return { ok: false, error: "Threads: creation id를 받지 못했습니다." };

  await new Promise((r) => setTimeout(r, 2500));
  const publishRes = await fetch(`${base}/${userId}/threads_publish`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ creation_id: createData.id, access_token: token }),
    signal: AbortSignal.timeout(30000),
  });
  if (!publishRes.ok) return { ok: false, error: `Threads 발행 실패: ${await readError(publishRes)}` };
  const publishData = (await publishRes.json()) as { id?: string };
  const externalId = publishData.id;
  return {
    ok: true,
    externalId,
    externalUrl: externalId ? `https://www.threads.net/@${account.handle || "me"}/post/${externalId}` : undefined,
  };
}

/* ---------------- Naver Blog / Cafe (Playwright, beta) ---------------- */

function detectChrome(): string | undefined {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ];
  return candidates.find((p) => fs.existsSync(p));
}

export function naverProfileDir(): string {
  return path.join(BROWSER_DIR, "naver");
}

function naverHeadless(): boolean {
  if (process.env.NAVER_HEADLESS === "1") return true;
  if (process.env.NAVER_HEADLESS === "0") return false;
  return process.platform === "linux" && !process.env.DISPLAY;
}

async function launchNaverBrowser(headless = naverHeadless()) {
  const { chromium } = await import("playwright-core");
  const executablePath = detectChrome();
  const context = await chromium.launchPersistentContext(naverProfileDir(), {
    headless,
    executablePath,
    viewport: { width: 1440, height: 960 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });
  return context;
}

async function findEditorFrame(page: import("playwright-core").Page) {
  for (let i = 0; i < 24; i++) {
    for (const frame of page.frames()) {
      try {
        const count = await frame.locator('[contenteditable="true"]').count();
        if (count > 0) return frame;
      } catch {
        /* frame detached */
      }
    }
    await page.waitForTimeout(500);
  }
  return null;
}

async function typeInto(
  frame: import("playwright-core").Frame,
  selectors: string[],
  text: string,
  page: import("playwright-core").Page,
  multiLine = false,
) {
  for (const sel of selectors) {
    const loc = frame.locator(sel).first();
    try {
      if ((await loc.count()) === 0) continue;
      await loc.click({ timeout: 4000 });
      if (multiLine) {
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]) await page.keyboard.insertText(lines[i]);
          if (i < lines.length - 1) await page.keyboard.press("Enter");
        }
      } else {
        await page.keyboard.insertText(text);
      }
      return true;
    } catch {
      /* try next selector */
    }
  }
  return false;
}

async function clickPublish(page: import("playwright-core").Page, frame: import("playwright-core").Frame | null) {
  // 1차: 에디터 상단 발행 버튼
  const tryClick = async (scope: import("playwright-core").Page | import("playwright-core").Frame) => {
    const buttons = scope.locator("button, a");
    const count = await buttons.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const b = buttons.nth(i);
      const text = (await b.innerText().catch(() => "")).trim();
      if (text === "발행" || text === "발행하기" || text === "등록") {
        if (await b.isVisible().catch(() => false)) {
          await b.click({ timeout: 3000 }).catch(() => undefined);
          return true;
        }
      }
    }
    return false;
  };
  if (frame && (await tryClick(frame))) return true;
  if (await tryClick(page)) return true;
  // 2차: 모달의 발행 버튼
  await page.waitForTimeout(1200);
  if (frame && (await tryClick(frame))) return true;
  await tryClick(page);
  return true;
}

async function saveDebugShot(page: import("playwright-core").Page, name: string) {
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const file = path.join(MEDIA_DIR, `naver-${name}.png`);
    await page.screenshot({ path: file, fullPage: false });
    return `/api/media/naver-${name}.png`;
  } catch {
    return "";
  }
}

function localImagePaths(images: string[]): string[] {
  const out: string[] = [];
  for (const url of images) {
    if (url.startsWith("/samples/")) {
      const p = path.join(process.cwd(), "public", url);
      if (fs.existsSync(p)) out.push(p);
    } else if (url.startsWith("/api/media/")) {
      const p = path.join(MEDIA_DIR, path.basename(url));
      if (fs.existsSync(p)) out.push(p);
    }
  }
  return out.slice(0, 4);
}

export async function publishNaverBlog(
  content: ContentItem,
  account: ChannelAccount,
  asset?: Asset,
): Promise<AdapterResult> {
  const blogId = account.config.blog_id?.trim();
  if (!blogId) return { ok: false, error: "네이버 블로그 아이디가 설정되지 않았습니다." };
  let context: Awaited<ReturnType<typeof launchNaverBrowser>> | null = null;
  let page: import("playwright-core").Page | null = null;
  try {
    context = await launchNaverBrowser();
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`https://blog.naver.com/PostWriteForm.naver?blogId=${encodeURIComponent(blogId)}`, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    await page.waitForTimeout(2000);
    if (page.url().includes("nid.naver.com")) {
      return {
        ok: false,
        error: "네이버 로그인이 필요합니다. 설정 → 채널 계정에서 '네이버 로그인 창 열기'로 한 번만 로그인하세요.",
      };
    }
    const frame = await findEditorFrame(page);
    if (!frame) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return { ok: false, error: `네이버 블로그 에디터를 찾지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    const titleOk = await typeInto(
      frame,
      [
        '.se-documentTitle [contenteditable="true"]',
        '[data-placeholder*="제목"]',
        ".se-title-text .se-text-paragraph",
        "input[placeholder*='제목']",
      ],
      content.title,
      page,
    );
    const bodyOk = await typeInto(
      frame,
      [
        '.se-component-content [contenteditable="true"]',
        '[data-placeholder*="본문"]',
        '[contenteditable="true"]',
      ],
      content.body,
      page,
      true,
    );
    // 이미지 첨부 (숨겨진 file input이 있으면)
    const files = localImagePaths(content.images);
    if (files.length) {
      try {
        const fileInput = frame.locator('input[type="file"]').first();
        if ((await fileInput.count()) > 0) {
          await fileInput.setInputFiles(files, { timeout: 5000 });
          await page.waitForTimeout(2500);
        }
      } catch {
        /* 이미지 첨부 실패해도 본문은 게시 시도 */
      }
    }
    if (!titleOk || !bodyOk) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return {
        ok: false,
        error: `제목/본문 입력에 실패했습니다.${shot ? ` 스크린샷: ${shot}` : ""}`,
      };
    }
    await clickPublish(page, frame);
    await page.waitForTimeout(3500);
    const currentUrl = page.url();
    if (currentUrl.includes("PostWriteForm") || currentUrl.includes("/postwrite")) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return {
        ok: false,
        error: `발행 버튼을 누르지 못했거나 추가 확인이 필요합니다.${shot ? ` 스크린샷: ${shot}` : ""}`,
      };
    }
    return { ok: true, externalUrl: currentUrl };
  } catch (e) {
    let shot = "";
    if (page) shot = await saveDebugShot(page, `blog-${content.id}`);
    return {
      ok: false,
      error: `${e instanceof Error ? e.message.slice(0, 200) : String(e)}${shot ? ` (스크린샷: ${shot})` : ""}`,
    };
  } finally {
    await context?.close().catch(() => undefined);
  }
}

export async function publishNaverCafe(
  content: ContentItem,
  account: ChannelAccount,
  _asset?: Asset,
): Promise<AdapterResult> {
  const cafeId = account.config.cafe_id?.trim();
  const menuId = account.config.menu_id?.trim();
  if (!cafeId || !menuId) return { ok: false, error: "네이버 카페 cafe_id / menu_id가 설정되지 않았습니다." };
  let context: Awaited<ReturnType<typeof launchNaverBrowser>> | null = null;
  let page: import("playwright-core").Page | null = null;
  try {
    context = await launchNaverBrowser();
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(
      `https://cafe.naver.com/ca-fe/cafes/${encodeURIComponent(cafeId)}/articles/write?menuId=${encodeURIComponent(menuId)}`,
      { waitUntil: "domcontentloaded", timeout: 45000 },
    );
    await page.waitForTimeout(2500);
    if (page.url().includes("nid.naver.com")) {
      return { ok: false, error: "네이버 로그인이 필요합니다. 설정 → 채널 계정에서 로그인하세요." };
    }
    const frame = await findEditorFrame(page);
    if (!frame) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return { ok: false, error: `카페 에디터를 찾지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    const titleOk = await typeInto(
      frame,
      [
        '[data-placeholder*="제목"]',
        '.article-head [contenteditable="true"]',
        "input[placeholder*='제목']",
        ".se-documentTitle [contenteditable='true']",
      ],
      content.title,
      page,
    );
    const bodyOk = await typeInto(
      frame,
      ['.se-component-content [contenteditable="true"]', '[contenteditable="true"]'],
      content.body,
      page,
      true,
    );
    if (!titleOk || !bodyOk) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return { ok: false, error: `제목/본문 입력 실패.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    await clickPublish(page, frame);
    await page.waitForTimeout(3000);
    return { ok: true, externalUrl: page.url() };
  } catch (e) {
    let shot = "";
    if (page) shot = await saveDebugShot(page, `cafe-${content.id}`);
    return {
      ok: false,
      error: `${e instanceof Error ? e.message.slice(0, 200) : String(e)}${shot ? ` (스크린샷: ${shot})` : ""}`,
    };
  } finally {
    await context?.close().catch(() => undefined);
  }
}
