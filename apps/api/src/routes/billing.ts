import type { Hono } from "hono";
import { withTenant } from "@locations/db";
import type { Env } from "../env";
import {
  stripeClient,
  priceIdForInterval,
  hasStripeEvent,
  recordStripeEvent,
  syncSubscriptionFromStripe,
} from "../billing";
import { emailForTenant, getDb, getSubscription } from "../services";
import { blockDemo } from "../guards";
import { clientIp } from "../rate-limit";
import { billingEmailKind, sendProductEmail } from "../email";
import { rejectIfLimited, requestDb, type AppEnv } from "./context";

export function registerBillingRoutes(app: Hono<AppEnv>) {

app.post("/api/billing/checkout", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `checkout:${user.id}:${ip}`, 10, 60 * 60_000);
  if (limited) return limited;
  const stripe = await stripeClient(c.env);
  if (!stripe) return c.json({ error: "Billing is not configured" }, 503);
  const body = (await c.req.json().catch(() => null)) as { interval?: "monthly" | "yearly" } | null;
  const interval = body?.interval === "yearly" ? "yearly" : "monthly";
  const priceId = priceIdForInterval(c.env, interval);
  if (!priceId) return c.json({ error: "Price is not configured" }, 503);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const existing = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: existing?.stripeCustomerId || undefined,
    customer_email: existing?.stripeCustomerId ? undefined : user.email,
    line_items: [{ price: priceId, quantity: 1 }],
    custom_text: {
      submit: { message: `Renews automatically until cancelled. Cancel in Settings > Billing > Manage billing. UK/EU statutory cancellation rights apply; immediate access does not waive them. Terms: ${c.env.BETTER_AUTH_URL}/terms Privacy: ${c.env.BETTER_AUTH_URL}/privacy Cookies: ${c.env.BETTER_AUTH_URL}/cookies` },
    },
    success_url: `${c.env.BETTER_AUTH_URL}/settings?billing=success`,
    cancel_url: `${c.env.BETTER_AUTH_URL}/settings?billing=cancel`,
    client_reference_id: tenant,
    metadata: { tenant },
    subscription_data: { metadata: { tenant } },
    automatic_tax: { enabled: true },
  });
  return c.json({ url: session.url });
});

app.post("/api/billing/portal", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `portal:${user.id}:${ip}`, 10, 60 * 60_000);
  if (limited) return limited;
  const stripe = await stripeClient(c.env);
  if (!stripe) return c.json({ error: "Billing is not configured" }, 503);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const existing = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  if (!existing?.stripeCustomerId) return c.json({ error: "No billing account" }, 404);
  const portal = await stripe.billingPortal.sessions.create({
    customer: existing.stripeCustomerId,
    return_url: `${c.env.BETTER_AUTH_URL}/settings`,
  });
  return c.json({ url: portal.url });
});

app.post("/api/billing/webhook", async (c) => {
  const stripe = await stripeClient(c.env);
  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return c.json({ error: "Billing is not configured" }, 503);
  const raw = await c.req.raw.text();
  const sig = c.req.header("stripe-signature");
  if (!sig) return c.json({ error: "Missing signature" }, 400);
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, sig, secret);
  } catch {
    return c.json({ error: "Invalid signature" }, 400);
  }
  const db = requestDb(c);
  if (await hasStripeEvent(db, event.id)) {
    return c.json({ received: true, duplicate: true });
  }

  const obj = event.data.object as {
    customer?: string;
    id?: string;
    subscription?: string;
    metadata?: { tenant?: string };
    client_reference_id?: string;
  };
  let tenant = obj.metadata?.tenant || obj.client_reference_id;
  if (!tenant && event.type.startsWith("customer.subscription") && obj.id) {
    const sub = await stripe.subscriptions.retrieve(obj.id);
    tenant = sub.metadata?.tenant;
    if (tenant) {
      await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
      const fresh = await recordStripeEvent(db, event.id, event.type);
      if (!fresh) return c.json({ received: true, duplicate: true });
      await sendBillingNotice(c.env, db, tenant, event.type, sub.status, event.id);
      return c.json({ received: true });
    }
    const fresh = await recordStripeEvent(db, event.id, event.type);
    if (!fresh) return c.json({ received: true, duplicate: true });
    return c.json({ received: true });
  }
  if (event.type.startsWith("customer.subscription") && tenant && obj.id) {
    const sub = await stripe.subscriptions.retrieve(obj.id);
    await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
    const fresh = await recordStripeEvent(db, event.id, event.type);
    if (!fresh) return c.json({ received: true, duplicate: true });
    await sendBillingNotice(c.env, db, tenant, event.type, sub?.status, event.id);
    return c.json({ received: true });
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as { subscription?: string; client_reference_id?: string };
    tenant = tenant || session.client_reference_id;
    if (tenant && session.subscription) {
      const sub = await stripe.subscriptions.retrieve(String(session.subscription));
      await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
      const fresh = await recordStripeEvent(db, event.id, event.type);
      if (!fresh) return c.json({ received: true, duplicate: true });
      await sendBillingNotice(c.env, db, tenant, event.type, sub?.status, event.id);
      return c.json({ received: true });
    }
  }
  const fresh = await recordStripeEvent(db, event.id, event.type);
  if (!fresh) return c.json({ received: true, duplicate: true });
  return c.json({ received: true });
});


async function sendBillingNotice(
  env: Env,
  db: ReturnType<typeof getDb>,
  tenant: string,
  eventType: string,
  status: string | undefined,
  eventId: string,
): Promise<void> {
  const kind = billingEmailKind(eventType, status);
  if (!kind) return;
  const recipient = await emailForTenant(db, tenant);
  if (!recipient) return;
  await sendProductEmail(env, {
    kind,
    to: recipient.email,
    role: recipient.role,
    idempotencyKey: eventId,
  });
}
}
