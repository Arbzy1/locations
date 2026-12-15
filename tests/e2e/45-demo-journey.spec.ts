import { expect, test, type Page } from "@playwright/test";

/** A map that has collapsed to nothing still exists in the page, so check its size. */
const MIN_MAP_HEIGHT = 300;

const TABS: { tab: string; path: string; heading: string; shows?: RegExp; map?: boolean }[] = [
  { tab: "Days", path: "/day", heading: "Day View", map: true },
  { tab: "Trips", path: "/trips", heading: "Day Trips" },
  { tab: "Places", path: "/visited", heading: "Where you've been", shows: /most visited/i },
  { tab: "Insights", path: "/insights", heading: "Insights", shows: /where you spent the most time/i },
  { tab: "Journey Cost", path: "/journey-cost", heading: "Journey cost" },
  { tab: "Map", path: "/hotspots", heading: "Hotspots", map: true },
];

/** Keeps the run off the free public map servers, which also makes it repeatable. */
async function stubMapTiles(page: Page, baseURL: string) {
  await page.route(
    (url) => url.origin !== new URL(baseURL).origin && url.protocol.startsWith("http"),
    (route) =>
      route.request().url().includes("/styles/")
        ? route.fulfill({ json: { version: 8, sources: {}, layers: [] } })
        : route.fulfill({ status: 204, body: "" }),
  );
}

async function expectMapFillsItsPane(page: Page) {
  const map = page.locator(".maplibregl-map:visible").first();
  await expect(map).toBeVisible();
  await expect
    .poll(async () => (await map.boundingBox())?.height ?? 0, { message: "map height in px" })
    .toBeGreaterThan(MIN_MAP_HEIGHT);
}

test("the demo shows every main tab without errors", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.push(`console: ${msg.text()} (${msg.location().url})`);
  });
  await stubMapTiles(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));

  await page.goto("/");
  await page.getByRole("button", { name: /try the demo/i }).click();
  await page.getByRole("button", { name: "Skip" }).click({ timeout: 20_000 });

  for (const { tab, path, heading, shows, map } of TABS) {
    await test.step(tab, async () => {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}(/|\\?|$)`));
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible({ timeout: 15_000 });
      if (shows) await expect(page.getByRole("heading", { name: shows }).first()).toBeVisible({ timeout: 15_000 });
      if (map) await expectMapFillsItsPane(page);
      await expect(page.locator(".animate-pulse:visible, .animate-spin:visible")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole("alert").filter({ visible: true })).toHaveCount(0);
    });
  }
  expect(problems).toEqual([]);
});
