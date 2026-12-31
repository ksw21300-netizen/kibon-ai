// 네이버 로그인 세션 저장용 브라우저 실행 (사용자가 직접 로그인 후 창을 닫으면 세션 유지)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.NOVIS_DATA_DIR || path.join(process.cwd(), "data");
const profileDir = path.join(dataDir, "browser", "naver");
const stateFile = path.join(dataDir, "browser", "naver-state.json");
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
  let saved = false;
  const saveSession = async () => {
    try {
      const cookies = await context.cookies(["https://www.naver.com", "https://nid.naver.com", "https://blog.naver.com"]);
      const ok = cookies.some((c) => c.name === "NID_AUT") || cookies.some((c) => c.name === "NID_SES");
      if (!ok) return false;
      await context.storageState({ path: stateFile });
      fs.chmodSync(stateFile, 0o600);
      if (!saved) log("naver session saved (NID_AUT/NID_SES)");
      saved = true;
      return true;
    } catch {
      return false;
    }
  };
  // NID_AUT/NID_SES 는 세션 쿠키라서 창을 닫기 전에 storageState 로 저장해야 자동 발행에서 재사용할 수 있다.
  const saver = setInterval(() => {
    void saveSession();
  }, 2500);
  await new Promise((resolve) => {
    const timer = setTimeout(async () => {
      clearInterval(saver);
      await saveSession();
      await context.close().catch(() => {});
      resolve(undefined);
    }, 10 * 60 * 1000);
    context.on("close", () => {
      clearInterval(saver);
      clearTimeout(timer);
      resolve(undefined);
    });
  });
  log("browser closed");
} catch (err) {
  log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
