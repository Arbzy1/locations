import { expect, test } from "@playwright/test";

test("without a connection, the app says so and recovers", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // The first visit is not controlled by the worker yet.
  await context.setOffline(true);
  await page.goto("/insights");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole("heading", { name: "You're offline" })).toHaveCount(0);
  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  expect(kept.filter((path) => !/^\/(assets\/|offline$|theme-boot\.js$|[\w-]+\.(png|svg)$)/.test(path))).toEqual([]);
});
