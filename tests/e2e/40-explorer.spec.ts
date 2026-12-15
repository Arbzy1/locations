import { expect, test } from "@playwright/test";

test.describe("40 explorer", () => {
  test("catalog place directory requires sign in", async ({ page }) => {
    await page.goto("/places");
    await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 });
  });

  test("unauthenticated home shows the landing page", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Privacy Policy" })).toBeVisible();
  });

  test("command palette sheet after demo login", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
    await page.goto("/");
    const demo = page.getByRole("button", { name: /try the demo/i });
    await expect(demo).toBeVisible({ timeout: 15_000 });
    await demo.click();
    const search = page.getByRole("button", { name: "Search", exact: true });
    await expect(search).toBeVisible({ timeout: 20_000 });
    const skipTour = page.getByRole("button", { name: "Skip" });
    await skipTour.click();
    await search.click();
    await expect(page.getByRole("dialog", { name: "Search" }).getByRole("textbox").or(page.getByRole("dialog", { name: "Search" }).getByRole("combobox")).first()).toBeVisible();
  });
});
