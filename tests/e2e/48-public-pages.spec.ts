import { expect, test } from "@playwright/test";

test("public pages fit a narrow phone, with the demo button in view", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
  for (const path of ["/", "/pricing", "/view", "/guides", "/status", "/changelog"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const tooWide = await page.locator("header, main, h1").evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.tagName),
    );
    expect(tooWide, path).toEqual([]);
    if (path === "/") await expect(page.getByRole("button", { name: /try the demo/i })).toBeInViewport({ ratio: 1 });
  }
});
