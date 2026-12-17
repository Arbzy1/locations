import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { KNOWN_ISSUES } from "../helpers/a11y-known";
import { goInApp, openDemo, settled, stubMapTiles } from "../helpers/e2e-demo";

const PUBLIC_PAGES = [
  { name: "Landing", path: "/" },
  { name: "Login", path: "/login" },
];
const DEMO_PAGES = [
  { name: "Hotspots", path: "/hotspots", heading: "Hotspots" },
  { name: "Day", path: "/day", heading: "Day View" },
  { name: "Trips", path: "/trips", heading: "Day Trips" },
  { name: "Places", path: "/visited", heading: "Where you've been" },
  { name: "Insights", path: "/insights", heading: "Insights" },
  { name: "Settings", path: "/settings", heading: "Settings" },
  { name: "Journey cost", path: "/journey-cost", heading: "Journey cost" },
];

type Finding = { page: string; rule: string; impact: string; help: string; where: string[] };

async function scan(page: Page, name: string): Promise<Finding[]> {
  await page.waitForTimeout(250); // With motion off, pages still fade in over 80ms.
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map((v) => ({
    page: name,
    rule: v.id,
    impact: v.impact ?? "unknown",
    help: v.help,
    where: v.nodes.map((n) => `${n.target.join(" ")} :: ${n.failureSummary?.split("\n").at(-1)?.trim() ?? ""}`),
  }));
}

/** Only "moderate" to axe, but headings are how screen reader users find their way around a page. */
const HEADING_RULES = ["page-has-heading-one", "heading-order"];

/** Serious, critical and heading problems fail the test; the rest are printed for triage. */
function check(findings: Finding[]) {
  const isKnown = (f: Finding) => KNOWN_ISSUES.some((k) => k.page === f.page && k.rule === f.rule);
  const blocking = findings.filter((f) => (["serious", "critical"].includes(f.impact) || HEADING_RULES.includes(f.rule)) && !isKnown(f));
  for (const f of findings.filter((other) => !blocking.includes(other))) {
    console.log(`axe ${f.impact}: ${f.page}, ${f.rule} (${f.where.length}): ${f.help}. ${f.where[0]}`);
  }
  expect(blocking.flatMap((f) => f.where.map((where) => `${f.page}, ${f.rule}: ${where}`))).toEqual([]);
}

for (const colorScheme of ["dark", "light"] as const) {
  test.describe(`accessibility, ${colorScheme}`, () => {
    // Motion off: a half-faded element has the wrong contrast.
    test.use({ colorScheme, contextOptions: { reducedMotion: "reduce" } });

    test("public pages", async ({ page, baseURL }) => {
      await stubMapTiles(page, baseURL!);
      await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
      const findings: Finding[] = [];
      for (const { name, path } of PUBLIC_PAGES) {
        await page.goto(path);
        await expect(page.getByRole("heading").first()).toBeVisible();
        findings.push(...(await scan(page, name)));
      }
      check(findings);
    });

    test("demo pages", async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await stubMapTiles(page, baseURL!);
      await openDemo(page);
      await page.mouse.move(0, 0); // Hovered controls fade slightly.
      const findings: Finding[] = [];
      for (const { name, path, heading } of DEMO_PAGES) {
        await goInApp(page, path);
        await expect(page.getByRole("dialog").filter({ hasText: /demo tour/i }), "the tour does not cover the page").toHaveCount(0);
        await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible({ timeout: 20_000 });
        await expect(settled(page)).toHaveCount(0, { timeout: 20_000 });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        findings.push(...(await scan(page, name)));
        if (name === "Day") {
          await page.getByRole("button", { name: "Table", exact: true }).click();
          await page.mouse.move(0, 0);
          await expect(page.getByRole("table")).toBeVisible();
          findings.push(...(await scan(page, "Day, table")));
        }
      }
      check(findings);
    });
  });
}
