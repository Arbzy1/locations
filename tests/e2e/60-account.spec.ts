import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "@playwright/test";

/**
 * Export and delete are promises in the privacy policy, so this runs the real thing: a
 * throwaway account, a made-up import, both downloads, then a check of every table.
 *
 * It needs owner access to the database. The variable is deliberately not DATABASE_URL,
 * so a local run can never create or delete accounts in whatever .env points at.
 */
const OWNER_URL = process.env.CI_DB_OWNER_URL ?? "";

const DAY = "2024-03-01";
const visit = (from: string, to: string, at: string, id: string) => ({
  startTime: `${DAY}T${from}:00Z`,
  endTime: `${DAY}T${to}:00Z`,
  visit: { topCandidate: { placeLocation: at, placeID: id, semanticType: "Unknown" } },
});
const TIMELINE = [
  visit("08:00", "09:00", "geo:10.000000,20.000000", "fake-e2e-start"),
  {
    startTime: `${DAY}T09:00:00Z`,
    endTime: `${DAY}T09:30:00Z`,
    activity: {
      start: "geo:10.000000,20.000000",
      end: "geo:10.100000,20.000000",
      distanceMeters: 11000,
      topCandidate: { type: "in passenger vehicle" },
    },
  },
  visit("09:30", "11:00", "geo:10.100000,20.000000", "fake-e2e-end"),
];

const jsonl = (bytes: Uint8Array) =>
  strFromU8(bytes)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

test("an account can export its data, then delete everything", async ({ page }) => {
  test.skip(!OWNER_URL && !process.env.CI, "needs the throwaway database from scripts/ci-db");
  if (!OWNER_URL) throw new Error("CI_DB_OWNER_URL is missing, so export and delete were not tested");
  test.setTimeout(120_000);
  const sql = neon(OWNER_URL);

  const email = `e2e-${randomBytes(6).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  execSync(`npm run auth:create-user -- ${email} ${password} Throwaway user`, {
    env: { ...process.env, DATABASE_URL: OWNER_URL },
    stdio: "pipe",
  });
  const [{ id: userId }] = await sql`SELECT id FROM "user" WHERE email = ${email}`;

  await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
  const signIn = async () => {
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };

  await test.step("import", async () => {
    await signIn();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await page.goto("/onboarding");
    await expect(page.getByRole("button", { name: "Choose file" })).toBeEnabled({ timeout: 15_000 });
    await page.locator('input[type="file"]').setInputFiles({
      name: "timeline.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(TIMELINE)),
    });
    await page
      .getByRole("alertdialog", { name: "Import preview" })
      .getByRole("button", { name: "Import Timeline", exact: true })
      .click();
    await expect(page.getByRole("link", { name: "Open your map" })).toBeVisible({ timeout: 30_000 });
  });

  let tenant = "";
  await test.step("export", async () => {
    await page.goto("/settings?section=privacy");
    const summary = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download summary JSON" }).click();
    const body = JSON.parse(readFileSync(await (await summary).path(), "utf8"));
    tenant = body.tenant;
    expect(tenant).toBeTruthy();
    expect(body.overview).toMatchObject({ total_visits: 2, total_activities: 1, days_with_data: 1 });

    const pack = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: "Download GDPR pack" }).click();
    const files = unzipSync(readFileSync(await (await pack).path()));
    // Exactly what went in: the demo account's history in the same tables must not leak.
    const visits = jsonl(files["visits.jsonl"]);
    expect(visits.map((v) => v.placeId).sort()).toEqual(["fake-e2e-end", "fake-e2e-start"]);
    expect(visits.map((v) => v.date)).toEqual([DAY, DAY]);
    expect(jsonl(files["activities.jsonl"])).toHaveLength(1);
    expect(JSON.parse(strFromU8(files["account.json"])).tenant).toBe(tenant);
  });

  // Asked of the database itself, so a table added later is checked without editing this test.
  const owned = (await sql`
    SELECT c.table_name, c.column_name FROM information_schema.columns c
    JOIN information_schema.tables t USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.column_name IN ('tenant', 'user_id')
  `) as { table_name: string; column_name: string }[];
  const rowsLeft = async () => {
    const left: Record<string, number> = {};
    for (const { table_name: table, column_name: column } of owned) {
      const [{ n }] = await sql.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "${column}" = $1`, [
        column === "tenant" ? tenant : userId,
      ]);
      if (n) left[table] = n;
    }
    return left;
  };
  const others = async () => (await sql`SELECT count(*)::int AS n FROM visits WHERE tenant <> ${tenant}`)[0].n;

  await test.step("delete", async () => {
    expect(await rowsLeft()).toMatchObject({ visits: 2, activities: 1, data_sources: 1, session: 1, account: 1 });
    const othersBefore = await others();
    expect(othersBefore).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Delete account" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete account" });
    await confirm.getByRole("button", { name: "Cancel" }).click();
    expect((await rowsLeft()).visits).toBe(2);

    await page.getByRole("button", { name: "Delete account" }).click();
    const deleted = page.waitForResponse("**/api/account/delete");
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    expect((await deleted).status()).toBe(200);

    expect(await rowsLeft()).toEqual({});
    expect(await sql`SELECT id FROM "user" WHERE id = ${userId}`).toEqual([]);
    expect(await others()).toBe(othersBefore);
  });

  await test.step("sign-in no longer works", async () => {
    expect((await page.request.get("/api/overview")).status()).toBe(401);
    const refused = page.waitForResponse("**/api/auth/sign-in/email");
    await signIn();
    expect((await refused).status()).toBe(401);
    await expect(page).toHaveURL(/\/login/);
  });
});
