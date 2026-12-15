import { expect, test, type Page } from "@playwright/test";
import { openDemo, settled, stubMapTiles } from "../helpers/e2e-demo";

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
  await openDemo(page);

  for (const { tab, path, heading, shows, map } of TABS) {
    await test.step(tab, async () => {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}(/|\\?|$)`));
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible({ timeout: 15_000 });
      if (shows) await expect(page.getByRole("heading", { name: shows }).first()).toBeVisible({ timeout: 15_000 });
      if (map) await expectMapFillsItsPane(page);
      await expect(settled(page)).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole("alert").filter({ visible: true })).toHaveCount(0);
    });
  }
  expect(problems).toEqual([]);
});
