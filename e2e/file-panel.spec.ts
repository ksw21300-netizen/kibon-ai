import { expect, test } from "@playwright/test";

test("right file panel lists workspace files and previews markdown", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "파일 미리보기 패널" }).click();
  const panel = page.getByRole("complementary", { name: "파일 미리보기 패널" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/작업 폴더 파일/)).toBeVisible();

  await panel.getByPlaceholder("파일 검색…").fill("README.md");
  await panel.getByRole("button", { name: /^README\.md README\.md$/ }).click();
  await expect(panel.getByRole("heading", { name: "NOVIS CHAT", level: 1 })).toBeVisible();

  await panel.getByRole("button", { name: "파일 패널 닫기" }).click();
  await expect(panel).toBeHidden();
});

test("write_file tool event opens the created file on the right", async ({ page }) => {
  const trace = {
    name: "write_file",
    args: JSON.stringify({ path: "README.md", content: "# Hello" }),
    result: "파일에 저장했습니다: README.md (7 bytes)",
  };
  const events = [
    { type: "tool", stream: 0, tool: trace },
    { type: "delta", stream: 0, delta: "README 파일을 만들었습니다." },
    {
      type: "done",
      stream: 0,
      messageId: 9001,
      model: "qwen3-vl:8b",
      content: "README 파일을 만들었습니다.",
      meta: { tools: [trace] },
    },
  ];
  const sse = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
      body: sse,
    });
  });

  await page.goto("/");
  const composer = page.locator("textarea").first();
  await composer.fill("파일 만들어줘");
  await page.keyboard.press("Enter");

  const panel = page.getByRole("complementary", { name: "파일 미리보기 패널" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "NOVIS CHAT", level: 1 })).toBeVisible();

  await panel.getByRole("button", { name: "파일 패널 닫기" }).click();
  await expect(panel).toBeHidden();
  await page.locator('main button[title*="파일에 저장했습니다"]').first().click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "NOVIS CHAT", level: 1 })).toBeVisible();
});
