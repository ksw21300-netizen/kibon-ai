// 네이버 자동 로그인(헤드리스 환경/클라우드 미리보기용) — 세션을 data/browser/naver 에 저장
// 사용법: node scripts/naver-auto-login.mjs <naverId> <envFileWithNaverPassword>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const [naverId, envFile] = process.argv.slice(2);
if (!naverId || !envFile) {
  console.error("usage: node scripts/naver-auto-login.mjs <naverId> <envFile>");
  process.exit(1);
}

function readEnvValue(file, key) {
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const k = trimmed.slice(0, eq).trim().replace(/^export\s+/, "");
    if (k !== key) continue;
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    return v;
  }
  return "";
}

const password = readEnvValue(envFile, "NAVER_PASSWORD");
if (!password) {
  console.error("NAVER_PASSWORD not found in env file");
  process.exit(1);
}

const dataDir = process.env.NOVIS_DATA_DIR || path.join(process.cwd(), "data");
const profileDir = path.join(dataDir, "browser", "naver");
fs.mkdirSync(profileDir, { recursive: true });

function detectChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

const headless = process.env.NAVER_HEADLESS !== "0";
const context = await chromium.launchPersistentContext(profileDir, {
  headless,
  executablePath: detectChrome(),
  viewport: { width: 1360, height: 900 },
  locale: "ko-KR",
  timezoneId: "Asia/Seoul",
  args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
});

try {
  const page = context.pages()[0] || (await context.newPage());
  await page.goto("https://nid.naver.com/nidlogin.login", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(1200);

  // 이미 로그인 세션이 있으면 로그인 페이지를 건너뛴다.
  const cookiesBefore = await context.cookies(["https://www.naver.com", "https://nid.naver.com"]);
  const hasSession = cookiesBefore.some((c) => c.name === "NID_AUT" || c.name === "NID_SES");
  if (!hasSession) {
    await page.locator("#id").fill(naverId);
    await page.locator("#pw").fill(password);
    await page.locator("#pw").press("Enter");
    await page.waitForTimeout(4500);
    let body = await page.locator("body").innerText().catch(() => "");

    // 해외 로그인 차단(본인확인) — NAVER_PHONE 에 등록된 휴대전화 번호를 넘겨주면 자동 입력
    if (body.includes("해외 로그인 차단") && (await page.locator("#phone_value").count()) > 0) {
      const rawPhone = (process.env.NAVER_PHONE || "").replace(/[^0-9]/g, "");
      if (!rawPhone) {
        console.log(JSON.stringify({ loggedIn: false, need: "NAVER_PHONE", url: page.url(), bodyText: body.replace(/\s+/g, " ").slice(0, 300) }));
        await page.screenshot({ path: "/tmp/naver-login-result.png" });
        throw new Error("NEED_NAVER_PHONE");
      }
      // 국가번호 +82 기본값: 국내 번호의 앞 0을 제거한다.
      const localPhone = rawPhone.startsWith("0") ? rawPhone.slice(1) : rawPhone;
      await page.locator("#phone_value").fill(localPhone);
      await page.locator("#phone_value").focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(4000);
      body = await page.locator("body").innerText().catch(() => "");
    }

    // 새 기기(브라우저) 등록 확인 — 등록해 두면 다음 로그인부터 생략된다.
    if ((await page.locator("#new.save").count()) > 0 && (await page.locator("#new.save").isVisible().catch(() => false))) {
      await page.locator("#new.save").click({ timeout: 5000 }).catch(async () => {
        await page.evaluate(() => document.querySelector("#new.save")?.click());
      });
      await page.waitForTimeout(4000);
    }
  }

  const cookies = await context.cookies(["https://www.naver.com", "https://nid.naver.com", "https://blog.naver.com"]);
  const names = cookies.map((c) => c.name);
  const loggedIn = names.includes("NID_AUT") || names.includes("NID_SES");
  let bodyText = "";
  try {
    bodyText = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600);
  } catch {
    /* ignore */
  }
  await page.screenshot({ path: "/tmp/naver-login-result.png" });
  fs.writeFileSync("/tmp/naver-login-result.txt", JSON.stringify({ url: page.url(), loggedIn, cookieNames: names, bodyText }, null, 2));

  if (loggedIn) {
    const stateFile = path.join(dataDir, "browser", "naver-state.json");
    await context.storageState({ path: stateFile });
    fs.chmodSync(stateFile, 0o600);
    await page.goto(`https://blog.naver.com/${encodeURIComponent(naverId)}`, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "/tmp/naver-blog-result.png" });
    console.log(JSON.stringify({ loggedIn: true, url: page.url(), cookieCount: cookies.length, blogTitle: await page.title().catch(() => ""), stateFile }));
  } else {
    console.log(JSON.stringify({ loggedIn: false, url: page.url(), bodyText }));
  }
} catch (err) {
  if (err instanceof Error && err.message === "NEED_NAVER_PHONE") process.exitCode = 2;
  else throw err;
} finally {
  await context.close().catch(() => undefined);
}
