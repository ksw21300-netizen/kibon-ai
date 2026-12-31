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

export function naverStateFile(): string {
  return path.join(BROWSER_DIR, "naver-state.json");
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
  // 네이버 NID_AUT/NID_SES 는 세션 쿠키라 브라우저 종료 후 프로필만으로는 유지되지 않는다.
  // 로그인 시 저장해 둔 storageState 쿠키를 매 실행마다 주입한다.
  try {
    const stateFile = naverStateFile();
    if (fs.existsSync(stateFile)) {
      const state = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { cookies?: unknown[] };
      if (Array.isArray(state.cookies) && state.cookies.length) {
        await context.addCookies(state.cookies as Parameters<typeof context.addCookies>[0]);
      }
    }
  } catch {
    /* 저장된 세션이 깨져 있으면 로그인 페이지로 이동해 실패 처리 */
  }
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://blog.naver.com" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://cafe.naver.com" });
  } catch {
    /* 클립보드 권한이 없으면 줄 단위 입력으로 폴백 */
  }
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

async function clickVisibleButton(
  scope: import("playwright-core").Page | import("playwright-core").Frame | import("playwright-core").Locator,
  selector: string,
  exactTexts: string[],
): Promise<boolean> {
  const preferred = scope.locator(selector).first();
  if ((await preferred.count().catch(() => 0)) > 0 && (await preferred.isVisible().catch(() => false))) {
    await preferred
      .click({ timeout: 4000, noWaitAfter: true })
      .catch(async () => {
        await preferred.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
      });
    return true;
  }
  const buttons = scope.locator("button, a");
  const count = await buttons.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const b = buttons.nth(i);
    const text = (await b.innerText().catch(() => "")).trim();
    if (exactTexts.includes(text) && (await b.isVisible().catch(() => false))) {
      await b
        .click({ timeout: 4000, noWaitAfter: true })
        .catch(async () => {
          await b.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
        });
      return true;
    }
  }
  return false;
}

async function clickNaverBlogPublish(
  page: import("playwright-core").Page,
  frame: import("playwright-core").Frame,
  hashtags: string[],
): Promise<{ top: boolean; confirm: boolean }> {
  // 1) 상단 발행 버튼 (SmartEditor One: .publish_btn__..., 구 에디터: 발행/등록)
  let top = await clickVisibleButton(page, 'button[class*="publish_btn"]', ["발행", "발행하기", "등록"]);
  if (!top) top = await clickVisibleButton(frame, 'button[class*="publish_btn"]', ["발행", "발행하기", "등록"]);
  if (!top) top = await clickVisibleButton(page, "button, a", ["발행", "발행하기", "등록"]);
  if (!top) return { top: false, confirm: false };
  await page.waitForTimeout(2000);

  // 2) 발행 설정 모달: 태그 입력 (실패해도 발행은 계속)
  const tagInput = page.locator('input[placeholder*="태그 입력"], input[class*="tag_input"]').first();
  if ((await tagInput.count().catch(() => 0)) > 0 && (await tagInput.isVisible().catch(() => false))) {
    for (const h of hashtags.slice(0, 10)) {
      const tag = h.replace(/^#/, "").trim();
      if (!tag) continue;
      try {
        await tagInput.click({ timeout: 1500 });
        await page.keyboard.insertText(tag);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(120);
      } catch {
        break;
      }
    }
  }

  // 3) 모달 확인 발행 버튼
  await page.waitForTimeout(300);
  const modalConfirm = page.locator('[class*="layer_publish"] button[class*="confirm_btn"]').first();
  if ((await modalConfirm.count().catch(() => 0)) > 0 && (await modalConfirm.isVisible().catch(() => false))) {
    await modalConfirm
      .click({ timeout: 5000, noWaitAfter: true })
      .catch(async () => {
        await modalConfirm.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
      });
    return { top: true, confirm: true };
  }
  const confirmByClass = page.locator('button[class*="confirm_btn"]').first();
  if ((await confirmByClass.count().catch(() => 0)) > 0 && (await confirmByClass.isVisible().catch(() => false))) {
    await confirmByClass
      .click({ timeout: 5000, noWaitAfter: true })
      .catch(async () => {
        await confirmByClass.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
      });
    return { top: true, confirm: true };
  }
  const modal = page.locator('[class*="layer_publish"]').first();
  const confirmed = await clickVisibleButton(modal, "button, a", ["발행", "발행하기", "등록"]);
  return { top: true, confirm: confirmed };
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
  _asset?: Asset,
): Promise<AdapterResult> {
  const blogId = account.config.blog_id?.trim();
  if (!blogId) return { ok: false, error: "네이버 블로그 아이디가 설정되지 않았습니다." };
  let context: Awaited<ReturnType<typeof launchNaverBrowser>> | null = null;
  let page: import("playwright-core").Page | null = null;
  try {
    context = await launchNaverBrowser();
    page = context.pages()[0] ?? (await context.newPage());
    const dialogs: string[] = [];
    page.on("dialog", async (d) => {
      dialogs.push(d.message());
      await d.accept().catch(() => undefined);
    });
    await page.goto(`https://blog.naver.com/PostWriteForm.naver?blogId=${encodeURIComponent(blogId)}`, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    await page.waitForTimeout(4200);
    if (page.url().includes("nid.naver.com")) {
      return {
        ok: false,
        error: "네이버 로그인이 필요합니다. 설정 → 채널 계정에서 '네이버 로그인 창 열기'로 한 번만 로그인하세요.",
      };
    }
    // 작성 중인 임시저장 글이 있으면 "이어서 작성하시겠습니까?" 팝업이 뜬다.
    // 자동 발행은 항상 새 글을 써야 하므로 "취소"를 눌러 빈 에디터로 시작한다.
    const draftPrompt = page.locator('button[class*="se-popup-button-cancel"]').first();
    if ((await draftPrompt.count().catch(() => 0)) > 0 && (await draftPrompt.isVisible().catch(() => false))) {
      await draftPrompt
        .click({ timeout: 3000, noWaitAfter: true })
        .catch(async () => {
          await draftPrompt.evaluate((el) => (el as HTMLElement).click()).catch(() => undefined);
        });
      await page.waitForTimeout(1500);
    }
    // SmartEditor One 은 .se-title-text / .se-section-text 의 p 요소에 입력한다.
    // contenteditable 속성은 숨김 버퍼에만 있어서 findEditorFrame 으로는 찾지 못한다.
    const frame = page.mainFrame();
    const titleSel = ".se-documentTitle .se-text-paragraph";
    const bodySel = ".se-section-text .se-text-paragraph";
    await frame.locator(titleSel).first().waitFor({ state: "visible", timeout: 15000 }).catch(() => undefined);
    const editorLoaded =
      (await frame.locator(titleSel).count().catch(() => 0)) > 0 ||
      (await frame.locator(bodySel).count().catch(() => 0)) > 0 ||
      (await frame.locator('[contenteditable="true"]:not([aria-hidden="true"])').count().catch(() => 0)) > 0;
    if (!editorLoaded) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return { ok: false, error: `네이버 블로그 에디터를 찾지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    const titleOk = await typeInto(
      frame,
      [
        ".se-documentTitle .se-text-paragraph",
        ".se-title-text .se-text-paragraph",
        '.se-documentTitle [contenteditable="true"]',
        "input[placeholder*='제목']",
      ],
      content.title,
      page,
    );
    // 본문은 클립보드 붙여넣기로 한 번에 넣는다. 줄 단위 입력은 이모지(📷)가 포함된 줄에서
    // 일부 글자가 누락되는 SmartEditor One 버그가 있어서 붙여넣기가 훨씬 안정적이다.
    const compact = (t: string) => t.replace(/\s+/g, "");
    const bodySelectors = [
      ".se-section-text .se-text-paragraph",
      '.se-component-content [contenteditable="true"]',
      '[data-placeholder*="본문"]',
      '[contenteditable="true"]',
    ];
    let bodyOk = false;
    try {
      const bodyLoc = frame.locator(bodySelectors[0]).first();
      if ((await bodyLoc.count()) > 0) {
        await bodyLoc.click({ timeout: 4000 });
        await page.evaluate(async (text) => {
          await navigator.clipboard.writeText(text);
        }, content.body);
        await page.keyboard.press("Control+V");
        const source = compact(content.body);
        const head = source.slice(0, Math.min(30, source.length));
        const tail = source.slice(-Math.min(30, source.length));
        for (let i = 0; i < 14; i++) {
          await page.waitForTimeout(500);
          const pasted = (await frame.locator(".se-section-text").allInnerTexts().catch(() => [])).join("\n");
          const got = compact(pasted);
          if (got.length >= source.length * 0.95 && got.includes(head) && got.includes(tail)) {
            bodyOk = true;
            break;
          }
        }
      }
    } catch {
      bodyOk = false;
    }
    if (!bodyOk) {
      bodyOk = await typeInto(frame, bodySelectors, content.body, page, true);
    }

    // 이미지 첨부: 스마트에디터 원의 사진 버튼 → 파일 선택창(filechooser)으로 업로드
    const files = localImagePaths(content.images);
    if (bodyOk && files.length) {
      for (const file of files.slice(0, 3)) {
        try {
          const imageBtn = frame.locator(".se-image-toolbar-button").first();
          if ((await imageBtn.count().catch(() => 0)) === 0) break;
          const chooserPromise = page.waitForEvent("filechooser", { timeout: 5000 });
          await imageBtn
            .click({ timeout: 4000 })
            .catch(async () => {
              await imageBtn.evaluate((el) => (el as HTMLElement).click());
            });
          const chooser = await chooserPromise;
          if (!chooser) break;
          await chooser.setFiles(file);
          await page.waitForTimeout(4500);
          await page.keyboard.press("Escape").catch(() => undefined);
          await page.waitForTimeout(400);
        } catch {
          break;
        }
      }
    }
    if (!titleOk || !bodyOk) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return {
        ok: false,
        error: `제목/본문 입력에 실패했습니다.${shot ? ` 스크린샷: ${shot}` : ""}`,
      };
    }
    const publish = await clickNaverBlogPublish(page, frame, content.hashtags);
    await page.waitForTimeout(5000);
    let currentUrl = page.url();
    if (!publish.top) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      return { ok: false, error: `발행 버튼을 찾지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    if (currentUrl.includes("PostWriteForm") || currentUrl.includes("/postwrite")) {
      const shot = await saveDebugShot(page, `blog-${content.id}`);
      const extra = !publish.confirm
        ? "발행 설정 창의 발행 버튼을 찾지 못했습니다."
        : dialogs.length
          ? `알림: ${dialogs.join(" / ").slice(0, 120)}`
          : "발행 버튼을 누른 뒤에도 작성 화면에 머물러 있습니다.";
      return {
        ok: false,
        error: `${extra}${shot ? ` 스크린샷: ${shot}` : ""}`,
      };
    }
    // 다른 탭에서 글이 열린 경우도 확인
    if (!currentUrl.includes(`blog.naver.com/${blogId}`) && !currentUrl.includes("PostView.naver")) {
      const other = context?.pages().find((p) => p.url().includes(`blog.naver.com/${blogId}`) || p.url().includes("PostView.naver"));
      if (other) currentUrl = other.url();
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
  const menuName = account.config.menu_name?.trim();
  if (!cafeId || !menuId) return { ok: false, error: "네이버 카페 cafe_id / menu_id가 설정되지 않았습니다." };
  if (!menuName) return { ok: false, error: "네이버 카페 게시판 이름(menu_name)이 설정되지 않았습니다." };
  let context: Awaited<ReturnType<typeof launchNaverBrowser>> | null = null;
  let page: import("playwright-core").Page | null = null;
  const dialogs: string[] = [];
  try {
    context = await launchNaverBrowser();
    page = context.pages()[0] ?? (await context.newPage());
    page.on("dialog", async (d) => {
      dialogs.push(d.message());
      await d.accept().catch(() => undefined);
    });
    await page.goto(
      `https://cafe.naver.com/ca-fe/cafes/${encodeURIComponent(cafeId)}/articles/write?menuId=${encodeURIComponent(menuId)}`,
      { waitUntil: "domcontentloaded", timeout: 45000 },
    );

    // 네이버 카페 새 에디터는 로딩까지 5~10초 이상 걸린다. 에디터 요소가 모두 뜰 때까지 기다린다.
    let loaded = false;
    for (let i = 0; i < 50; i++) {
      await page.waitForTimeout(500);
      if (page.url().includes("nid.naver.com")) break;
      loaded = await page
        .evaluate(
          () =>
            Boolean(
              document.querySelector("textarea.textarea_input") &&
                document.querySelector(".se-section-text") &&
                document.querySelector(".se-image-toolbar-button"),
            ),
        )
        .catch(() => false);
      if (loaded) break;
    }
    if (page.url().includes("nid.naver.com")) {
      return {
        ok: false,
        error: "네이버 로그인이 필요합니다. 설정 → 채널 계정에서 '네이버 로그인 창 열기'로 한 번만 로그인하세요.",
      };
    }
    if (!loaded) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return { ok: false, error: `카페 글쓰기 화면을 불러오지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    const frame = page.mainFrame();

    // 게시판 선택 (새 카페 글쓰기는 URL의 menuId를 자동 선택하지 않으므로 드롭다운에서 이름으로 고른다)
    const boardSelect = frame.locator('button[aria-haspopup="true"]').first();
    const currentBoard = (await boardSelect.innerText().catch(() => "")).trim();
    if (!currentBoard.includes(menuName)) {
      await boardSelect
        .click({ timeout: 5000 })
        .catch(async () => {
          await boardSelect.evaluate((el) => (el as HTMLElement).click());
        });
      await page.waitForTimeout(900);
      const option = page.getByText(menuName, { exact: true }).last();
      if ((await option.count().catch(() => 0)) === 0) {
        const shot = await saveDebugShot(page, `cafe-${content.id}`);
        return {
          ok: false,
          error: `게시판 '${menuName}'을(를) 찾지 못했습니다. 글쓰기 가능한 게시판 이름인지 확인하세요.${shot ? ` 스크린샷: ${shot}` : ""}`,
        };
      }
      await option
        .click({ timeout: 4000 })
        .catch(async () => {
          await option.evaluate((el) => (el as HTMLElement).click());
        });
      await page.waitForTimeout(1600);
    }
    const selectedBoard = (await boardSelect.innerText().catch(() => "")).trim();
    if (!selectedBoard.includes(menuName)) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return {
        ok: false,
        error: `게시판 선택에 실패했습니다. (현재: ${selectedBoard.slice(0, 30)})${shot ? ` 스크린샷: ${shot}` : ""}`,
      };
    }

    // 제목
    const titleLoc = frame.locator("textarea.textarea_input").first();
    await titleLoc.fill(content.title, { timeout: 5000 });

    // 본문: 게시판별 기본 안내문(템플릿)이 미리 들어있을 수 있으므로 지우고 붙여넣는다.
    const compact = (t: string) => t.replace(/\s+/g, "");
    const bodyLoc = frame.locator(".se-section-text .se-text-paragraph").first();
    await bodyLoc.click({ timeout: 5000 });
    await page.keyboard.press("Control+A");
    await page.waitForTimeout(150);
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(600);
    const bodyAfterClear = frame.locator(".se-section-text .se-text-paragraph").first();
    if ((await bodyAfterClear.count().catch(() => 0)) > 0) {
      await bodyAfterClear.click({ timeout: 3000 }).catch(() => undefined);
    }
    let bodyOk = false;
    try {
      await page.evaluate(async (text) => {
        await navigator.clipboard.writeText(text);
      }, content.body);
      await page.keyboard.press("Control+V");
      const source = compact(content.body);
      const head = source.slice(0, Math.min(30, source.length));
      const tail = source.slice(-Math.min(30, source.length));
      for (let i = 0; i < 14; i++) {
        await page.waitForTimeout(500);
        const pasted = (await frame.locator(".se-section-text").allInnerTexts().catch(() => [])).join("\n");
        const got = compact(pasted);
        if (got.length >= source.length * 0.95 && got.includes(head) && got.includes(tail)) {
          bodyOk = true;
          break;
        }
      }
    } catch {
      bodyOk = false;
    }
    if (!bodyOk) {
      bodyOk = await typeInto(
        frame,
        [".se-section-text .se-text-paragraph", '.se-component-content [contenteditable="true"]'],
        content.body,
        page,
        true,
      );
    }

    // 이미지 첨부 (최대 3장)
    const files = localImagePaths(content.images);
    if (bodyOk && files.length) {
      for (const file of files.slice(0, 3)) {
        try {
          const imageBtn = frame.locator(".se-image-toolbar-button").first();
          if ((await imageBtn.count().catch(() => 0)) === 0) break;
          const chooserPromise = page.waitForEvent("filechooser", { timeout: 5000 });
          await imageBtn
            .click({ timeout: 4000 })
            .catch(async () => {
              await imageBtn.evaluate((el) => (el as HTMLElement).click());
            });
          const chooser = await chooserPromise;
          if (!chooser) break;
          await chooser.setFiles(file);
          await page.waitForTimeout(4500);
          await page.keyboard.press("Escape").catch(() => undefined);
          await page.waitForTimeout(400);
        } catch {
          break;
        }
      }
    }
    if (!bodyOk) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return { ok: false, error: `제목/본문 입력에 실패했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }

    // 등록 버튼 (a.BaseButton--skinGreen) → 성공 시 글 보기 URL로 리다이렉트
    const clicked = await clickVisibleButton(
      page,
      'a[role="button"][class*="BaseButton--skinGreen"], button[class*="BaseButton--skinGreen"]',
      ["등록"],
    );
    if (!clicked) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      return { ok: false, error: `등록 버튼을 찾지 못했습니다.${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    await page.waitForTimeout(5500);
    const currentUrl = page.url();
    if (currentUrl.includes("/articles/write") || currentUrl.includes("articles/write")) {
      const shot = await saveDebugShot(page, `cafe-${content.id}`);
      const extra = dialogs.length ? `알림: ${dialogs.join(" / ").slice(0, 140)}` : "등록 버튼을 누른 뒤에도 글쓰기 화면에 머물러 있습니다.";
      return { ok: false, error: `${extra}${shot ? ` 스크린샷: ${shot}` : ""}` };
    }
    let externalId: string | undefined;
    try {
      let decoded = decodeURIComponent(currentUrl);
      decoded = decodeURIComponent(decoded);
      externalId = decoded.match(/articleid=(\d+)/i)?.[1];
    } catch {
      /* ignore */
    }
    return { ok: true, externalUrl: currentUrl, externalId };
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
