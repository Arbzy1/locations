import { execSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { expect, test } from "@playwright/test";

/**
 * Stripe test-mode end to end: checkout with the test card, the signed
 * webhook that syncs the subscription, then the billing portal.
 *
 * Runs only when the owner has added these GitHub repository secrets
 * (test mode only, never live keys):
 *   STRIPE_TEST_SECRET_KEY      sk_test_... from the Stripe dashboard
 *   STRIPE_TEST_PRICE_MONTHLY   a test-mode recurring price id
 *   STRIPE_TEST_WEBHOOK_SECRET  any whsec_... value invented for this test;
 *                               the spec signs its own event with it, since
 *                               Stripe cannot reach a CI Worker. It is not
 *                               a dashboard endpoint secret.
 * Without them the test skips with the names above. The local Worker gets
 * the same values from scripts/dev-local.mjs, which refuses live keys.
 * Checkout also needs automatic tax set up in Stripe test mode, because
 * /api/billing/checkout enables it.
 */
const STRIPE_KEY = process.env.STRIPE_TEST_SECRET_KEY?.trim() ?? "";
const WEBHOOK_SECRET = process.env.STRIPE_TEST_WEBHOOK_SECRET?.trim() ?? "";
const PRICE_MONTHLY = process.env.STRIPE_TEST_PRICE_MONTHLY?.trim() ?? "";
const OWNER_URL = process.env.CI_DB_OWNER_URL ?? "";
const MISSING = [
  ["STRIPE_TEST_SECRET_KEY", STRIPE_KEY],
  ["STRIPE_TEST_WEBHOOK_SECRET", WEBHOOK_SECRET],
  ["STRIPE_TEST_PRICE_MONTHLY", PRICE_MONTHLY],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

async function stripeApi(path: string, method = "GET") {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${STRIPE_KEY}` },
  });
  if (!res.ok) throw new Error(`Stripe ${method} ${path} failed with ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

test.describe("50 billing", () => {
  test("checkout, signed webhook and portal in Stripe test mode", async ({ page }) => {
    test.skip(
      MISSING.length > 0,
      `Stripe test-mode secrets missing (${MISSING.join(", ")}): add them as GitHub repository secrets, test mode only`,
    );
    if (!STRIPE_KEY.startsWith("sk_test_")) {
      throw new Error("STRIPE_TEST_SECRET_KEY is not a test-mode key. Refusing to run against live Stripe.");
    }
    if (!OWNER_URL) {
      throw new Error("CI_DB_OWNER_URL is missing, so the throwaway billing account was not tested");
    }
    test.setTimeout(180_000);

    // A real account, not the demo: demo users are blocked from billing.
    const sql = neon(OWNER_URL);
    const email = `e2e-billing-${randomBytes(6).toString("hex")}@example.com`;
    const password = randomBytes(18).toString("base64url");
    execSync(`npm run auth:create-user -- ${email} ${password} Billing user`, {
      env: { ...process.env, DATABASE_URL: OWNER_URL },
      stdio: "pipe",
    });
    const [{ id: userId }] = await sql`SELECT id FROM "user" WHERE email = ${email}`;

    await page.addInitScript(() => localStorage.setItem("locations-storage-consent", "deny"));
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

    let subscriptionId = "";
    try {
      const checkout = await page.request.post("/api/billing/checkout", {
        data: { interval: "monthly" },
      });
      expect(checkout.status(), await checkout.text()).toBe(200);
      const { url } = (await checkout.json()) as { url: string };
      expect(url).toContain("checkout.stripe.com");
      const sessionId = /cs_test_[A-Za-z0-9]+/.exec(url)?.[0];
      expect(sessionId, "checkout session id in the Stripe URL").toBeTruthy();

      await page.goto(url);
      await page.locator("#cardNumber").fill("4242 4242 4242 4242");
      await page.locator("#cardExpiry").fill("12 / 34");
      await page.locator("#cardCvc").fill("123");
      const name = page.locator("#billingName");
      if (await name.count()) await name.fill("Billing user");
      const postcode = page.locator("#billingPostalCode");
      if (await postcode.count()) await postcode.fill("SW1A 1AA");
      await page.getByRole("button", { name: /subscribe|pay/i }).last().click();
      await expect(page).toHaveURL(/billing=success/, { timeout: 60_000 });

      const session = await stripeApi(`checkout/sessions/${sessionId}`);
      subscriptionId = String(session.subscription ?? "");
      expect(subscriptionId, "subscription created by checkout").toBeTruthy();

      // Stripe cannot deliver to a CI Worker, so sign the same event shape
      // ourselves. The handler re-fetches the subscription from Stripe, so
      // the sync it writes is the real test-mode subscription.
      const payload = JSON.stringify({
        id: `evt_e2e_${randomBytes(8).toString("hex")}`,
        type: "checkout.session.completed",
        data: {
          object: {
            id: sessionId,
            subscription: subscriptionId,
            client_reference_id: userId,
            metadata: { tenant: userId },
          },
        },
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", WEBHOOK_SECRET)
        .update(`${timestamp}.${payload}`)
        .digest("hex");
      const webhook = await page.request.post("/api/billing/webhook", {
        headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
        data: payload,
      });
      expect(webhook.status(), await webhook.text()).toBe(200);

      const portal = await page.request.post("/api/billing/portal");
      expect(portal.status(), await portal.text()).toBe(200);
      const { url: portalUrl } = (await portal.json()) as { url: string };
      expect(portalUrl).toContain("billing.stripe.com");
      await page.goto(portalUrl);
      await expect(page.getByText(/billing|subscription/i).first()).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      if (subscriptionId) await stripeApi(`subscriptions/${subscriptionId}`, "DELETE").catch(() => {});
    }
  });
});
