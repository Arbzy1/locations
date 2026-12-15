export type Env = {
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ASSETS: Fetcher;
  UPLOADS: R2Bucket;
  IMPORT_QUEUE?: Queue;
  /** Phone sync buffers, one Durable Object per user (apps/api/src/live/buffer.ts). */
  LIVE?: DurableObjectNamespace;
  /** Shared rate limit counters (apps/api/src/limits/counter.ts). */
  LIMITS?: DurableObjectNamespace;
  /** "true" turns on phone sync (token creation and the ingest route). */
  LIVE_INGEST_ENABLED?: string;
  DISABLE_SIGNUP?: string;
  CSP_ENFORCE?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  DEMO_EMAIL?: string;
  DEMO_PASSWORD?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_MONTHLY?: string;
  STRIPE_PRICE_YEARLY?: string;
  PUBLIC_PRICE_MONTHLY_LABEL?: string;
  PUBLIC_PRICE_YEARLY_LABEL?: string;
  PUBLIC_TRIAL_DAYS?: string;
  GRACE_DAYS?: string;
  MAP_TILE_DARK_URL?: string;
  MAP_TILE_LIGHT_URL?: string;
  MAP_STYLE_DARK_URL?: string;
  MAP_STYLE_LIGHT_URL?: string;
  MAP_CUSTOM_TILE_HOSTS?: string;
  OSRM_BASE?: string;
  GEOCODE_BASE?: string;
  MAP_TILE_ATTR?: string;
  GLOBE_ENABLED?: string;
  DEMO_TOUR?: string;
  LANDING_ENABLED?: string;
  /** Journey cost: "1" serves recorded routing, price, and DVLA fixtures (local dev). */
  BRIM_FIXTURES?: string;
  GOOGLE_MAPS_API_KEY?: string;
  DVLA_VES_API_KEY?: string;
  /** Journey cost: AES key for stored registration plates (base64, 32 bytes). */
  VRM_ENCRYPTION_KEY?: string;
  /** Journey cost: monthly Google Routes spend tracking before OSRM failover. */
  ROUTING_SPENT_USD?: string;
  ROUTING_CEILING_USD?: string;
  /** Journey cost: GOV.UK Fuel Finder API credentials for the forecourt price sync. */
  FUEL_FINDER_CLIENT_ID?: string;
  FUEL_FINDER_CLIENT_SECRET?: string;
  /** Turnstile on sign-up, sign-in and password reset: on only when all three are set. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** Comma-separated frontend hostnames siteverify must report, e.g. "locations.example.com". */
  TURNSTILE_HOSTNAMES?: string;
  /** Sentry DSN for error reports (scrubbed of places and people); off when unset. */
  SENTRY_DSN?: string;
};

export function googleAuthEnabled(env: Pick<Env, "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET">): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}
