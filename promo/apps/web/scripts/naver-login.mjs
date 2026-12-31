// 네이버 로그인 세션 저장용 브라우저 실행 (사용자가 직접 로그인 후 창을 닫으면 세션 유지)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.NOVIS_DATA_DIR || path.join(process.cwd(), "data");
const profileDir = path.join(dataDir, "browser", "naver");
fs.mkdirSync(profileDir, { recursive: true });
const logFile = path.join(dataDir, "naver-login.log");
const log = (msg) => fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);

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

try {
  log("launching naver login browser");
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    executablePath: detectChrome(),
    viewport: { width: 1360, height: 900 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto("https://nid.naver.com/nidlogin.login", { waitUntil: "domcontentloaded", timeout: 60000 });
  log("opened login page; close the window after login");
  await new Promise((resolve) => {
    const timer = setTimeout(async () => {
      await context.close().catch(() => {});
      resolve(undefined);
    }, 10 * 60 * 1000);
    context.on("close", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
  });
  log("browser closed");
} catch (err) {
  log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
