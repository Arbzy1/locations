import { expect, test, type Page } from "@playwright/test";
import { MODE_DETECTOR_VERSION } from "@locations/db/rail";
import timeline from "../fixtures/timeline/semantic-segments.json";

const timelineFile = {
  name: "location-history.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(timeline)),
};

async function mockImportAccount(page: Page, { emailVerified = true, entitled = true } = {}) {
  let imported = false;
  await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const respond = (json: unknown) => route.fulfill({ json });
    switch (path) {
      case "/api/auth/get-session":
        return respond({ user: { id: "test-user", email: "test@example.com", emailVerified, role: "user" }, session: {} });
      case "/api/config":
        return respond({ billingConfigured: true });
      case "/api/me":
        return respond({ entitlements: { entitled, status: entitled ? "active" : "none" }, uploadLimitBytes: 80 * 1024 * 1024 });
      case "/api/overview":
        return respond({ total_visits: imported ? 1 : 0, total_activities: 0 });
      case "/api/import/status":
        return respond({ visitCount: imported ? 1 : 0, latestJob: null });
      case "/api/aggregates/status":
        return respond({ stale: false, modeVersion: MODE_DETECTOR_VERSION });
      case "/api/aggregates/input":
        return respond({ rows: [], next: null });
      case "/api/sources":
        return respond([]);
      case "/api/import/start":
        return respond({ jobId: "example-job" });
      case "/api/import/example-job/finish":
        imported = true;
        return respond({});
      case "/api/import/example-job/rows":
      case "/api/aggregates":
        return respond({});
      default:
        return route.fulfill({ status: 404, json: {} });
    }
  });
}

test("public export guide works on a phone before sign-in", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.route("**/api/auth/get-session", (route) => route.fulfill({ body: "null", contentType: "application/json" }));
  await page.route("**/api/config", (route) => route.fulfill({ json: {} }));
  await page.goto("/");
  await page.getByRole("button", { name: "Reject saved preferences", exact: true }).click();
  await page.getByRole("link", { name: "Timeline export guide" }).click();
  await expect(page.getByRole("heading", { name: "Google Timeline export guide" })).toBeVisible();

  await page.getByRole("button", { name: "Android", exact: true }).click();
  await expect(page.getByRole("region", { name: "Android instructions" })).toContainText("Location services");
  await page.getByRole("button", { name: "iPhone or iPad" }).click();
  await expect(page.getByRole("region", { name: "iPhone or iPad instructions" })).toContainText("Save to Files");
  await page.getByRole("button", { name: "Older Takeout export" }).click();
  await expect(page.getByRole("region", { name: "Older Takeout export instructions" })).toContainText("Deselect all");
  await expect(page.getByRole("link", { name: "Open Google Takeout" })).toHaveAttribute("href", "https://takeout.google.com/");
  await page.getByRole("button", { name: "Missing export or missing trips?" }).click();
  await expect(page.getByText("I changed phones or older dates are missing")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to import", exact: true })).toHaveAttribute("href", "/login");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("onboarding recovers from a wrong file and imports a reviewed Timeline", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ colorScheme: "dark" });
  await mockImportAccount(page);
  await page.goto("/onboarding");
  const chooser = page.getByRole("button", { name: "Choose file" });
  await expect(chooser).toBeEnabled();
  const fileChooser = page.waitForEvent("filechooser");
  await chooser.click();
  await (await fileChooser).setFiles({ name: "Settings.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  const input = page.locator('input[type="file"]');
  await expect(page.getByRole("alert").filter({ hasText: "does not contain Timeline history" })).toBeVisible();

  await input.setInputFiles(timelineFile);
  const preview = page.getByRole("alertdialog", { name: "Import preview" });
  await expect(preview).toContainText("location-history.json");
  await expect(preview).toContainText("2024-06-02");
  await expect(preview.getByRole("button", { name: "Replace source" })).toHaveCount(0);
  await preview.getByRole("button", { name: "Cancel" }).click();
  await expect(chooser).toBeFocused();
  await input.setInputFiles(timelineFile);
  await preview.getByRole("button", { name: "Import Timeline", exact: true }).click();
  await expect(page.getByRole("link", { name: "Open your map" })).toBeVisible();
});

test("export instructions stay available while upload needs email verification", async ({ page }) => {
  await mockImportAccount(page, { emailVerified: false, entitled: false });
  await page.goto("/onboarding");
  await expect(page.getByRole("button", { name: "Choose file" })).toBeDisabled();
  await expect(page.getByText("Verify your email above to choose a file.")).toBeVisible();
  await page.goto("/settings?section=data");
  await expect(page.getByRole("button", { name: "Choose file" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Verify email", exact: true })).toBeVisible();
  const guide = page.getByRole("button", { name: "How to get your Timeline file" });
  await expect(guide).toHaveAttribute("aria-expanded", "false");
  await guide.click();
  await page.getByRole("button", { name: "Android", exact: true }).click();
  await expect(page.getByRole("region", { name: "Android instructions" })).toContainText("Export Timeline data");
});

test("onboarding links verified users to the plan required for import", async ({ page }) => {
  await mockImportAccount(page, { entitled: false });
  await page.goto("/onboarding");
  await expect(page.getByText("Complete the billing step above to choose a file.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose file" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Subscribe in Billing Settings" })).toHaveAttribute("href", "/settings?section=billing");
});
