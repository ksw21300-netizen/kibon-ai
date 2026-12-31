import { expect, test } from "@playwright/test";

test("home screen renders the empty state", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "무엇을 도와드릴까요?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "새 대화" })).toBeVisible();
});

test("settings dialog: tabs open and Escape closes it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "설정 열기" }).click();
  const dialog = page.getByRole("dialog", { name: "설정" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "도구·지식" }).click();
  await expect(dialog.getByText("지식창고 상태")).toBeVisible();

  await dialog.getByRole("button", { name: "모델 관리" }).click();
  await expect(dialog.getByText(/설치된 모델/)).toBeVisible();
  await expect(dialog.getByText("새 모델 받기 (Ollama)")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("prompt library popover opens", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "프롬프트 라이브러리" }).click();
  await expect(page.getByText("빠른 작업")).toBeVisible();
  await expect(page.getByText("저장한 프롬프트")).toBeVisible();
});

test("Cmd/Ctrl+K focuses conversation search", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "무엇을 도와드릴까요?" })).toBeVisible();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
  await expect(page.getByPlaceholder("대화 검색 (⌘K)")).toBeFocused();
});

test("model list loads from the local Ollama server", async ({ page }) => {
  await page.goto("/");
  const select = page.getByLabel("모델 선택").first();
  await expect(select).toBeVisible();
  await expect
    .poll(async () => select.locator("option").count(), { timeout: 20_000 })
    .toBeGreaterThan(0);
});

test("composer plugins, skills and loops panels open and close", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "플러그인", exact: true }).click();
  await expect(page.getByText("로컬 MCP 서버 추가")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("로컬 MCP 서버 추가")).toBeHidden();

  await page.getByRole("button", { name: "스킬", exact: true }).click();
  await expect(page.getByPlaceholder("스킬 검색…")).toBeVisible();
  await page.getByRole("button", { name: "패널 닫기" }).click();
  await expect(page.getByPlaceholder("스킬 검색…")).toBeHidden();

  await page.getByRole("button", { name: "루프", exact: true }).click();
  await expect(page.getByText("새 루프 만들기")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("새 루프 만들기")).toBeHidden();
});
