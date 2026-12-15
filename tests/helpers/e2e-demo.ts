import type { Page } from "@playwright/test";

/** Keeps a run off the free public map servers, which also makes it repeatable. */
export async function stubMapTiles(page: Page, baseURL: string) {
  await page.route(
    (url) => url.origin !== new URL(baseURL).origin && url.protocol.startsWith("http"),
    (route) =>
      route.request().url().includes("/styles/")
        ? route.fulfill({ json: { version: 8, sources: {}, layers: [] } })
        : route.fulfill({ status: 204, body: "" }),
  );
}

/** Signs in as the demo user and skips the tour. Ends on the Hotspots map. */
export async function openDemo(page: Page) {
  await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
  await page.goto("/");
  await page.getByRole("button", { name: /try the demo/i }).click();
  await page.getByRole("button", { name: "Skip" }).click({ timeout: 20_000 });
}

/** Waits until a page has finished loading its data. */
export const settled = (page: Page) => page.locator(".animate-pulse:visible, .animate-spin:visible");

/** Moves to another page without reloading: a reload would reopen the demo tour over the page. */
export async function goInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    history.pushState({}, "", to);
    dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }, path);
}
