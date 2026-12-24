import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  real,
  jsonb,
  index,
  serial,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import type { ModeDetection } from "./rail.js";

/** Tenant id: `"demo"` for the public demo, otherwise the Better Auth user id. */
export type TenantId = string;

export type ImportJobStatus = "pending" | "processing" | "ready" | "error";

/** Recorded GPS fix along a journey: `[lat, lon, unixSeconds]` from Timeline `timelinePath`. */
export type PathPoint = [number, number, number];

export type ExportJobStatus = ImportJobStatus | "expired";

export type SubscriptionStatus =
  | "none"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";

export const PLACE_COLOR_TOKENS = [
  "accent",
  "visit",
  "walk",
  "train",
  "car",
  "bus",
  "cycle",
] as const;

export type PlaceColorToken = (typeof PLACE_COLOR_TOKENS)[number];

export type DistanceUnit = "mi" | "km";

/* ─── Better Auth tables ─── */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  role: text("role").default("user"),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
});

/** Better Auth two-factor plugin: authenticator secret and backup codes (encrypted by Better Auth). */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until"),
  },
  (t) => [index("two_factor_user_id_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

/** Better Auth passkey plugin: WebAuthn credentials linked to a user. */
export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull().default(0),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull().default(false),
    transports: text("transports"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    aaguid: text("aaguid"),
  },
  (t) => [
    index("passkey_user_id_idx").on(t.userId),
    uniqueIndex("passkey_credential_id_uidx").on(t.credentialID),
  ],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/* ─── Data sources (one Google account export per row) ─── */

export const dataSources = pgTable(
  "data_sources",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    label: text("label").notNull(),
    color: text("color").$type<PlaceColorToken | null>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("data_sources_tenant_label_uidx").on(t.tenant, t.label),
    index("data_sources_tenant_idx").on(t.tenant),
  ],
);

export const importJobs = pgTable(
  "import_jobs",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    sourceId: text("source_id").notNull(),
    userId: text("user_id").notNull(),
    status: text("status").notNull().$type<ImportJobStatus>(),
    error: text("error"),
    visitCount: integer("visit_count"),
    activityCount: integer("activity_count"),
    parsedCount: integer("parsed_count"),
    merge: boolean("merge").notNull().default(false),
    chosenFile: text("chosen_file"),
    r2Key: text("r2_key"),
    notifiedAt: timestamp("notified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("import_jobs_tenant_idx").on(t.tenant),
    index("import_jobs_user_id_idx").on(t.userId),
  ],
);

export const exportJobs = pgTable(
  "export_jobs",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    userId: text("user_id").notNull(),
    status: text("status").notNull().$type<ExportJobStatus>(),
    error: text("error"),
    visitCount: integer("visit_count"),
    activityCount: integer("activity_count"),
    r2Key: text("r2_key"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("export_jobs_tenant_idx").on(t.tenant),
    index("export_jobs_user_id_idx").on(t.userId),
  ],
);

/* ─── Location data (tenant-scoped) ─── */

export const visits = pgTable(
  "visits",
  {
    id: serial("id").primaryKey(),
    tenant: text("tenant").notNull().default("personal"),
    sourceId: text("source_id"),
    start: text("start").notNull(),
    end: text("end").notNull(),
    date: text("date").notNull(),
    lat: real("lat").notNull(),
    lon: real("lon").notNull(),
    cluster: text("cluster").notNull(),
    semanticType: text("semantic_type").notNull(),
    placeId: text("place_id"),
    durationMinutes: real("duration_minutes").notNull(),
    /** Median of the GPS fixes recorded during the stay (Timeline timelinePath). */
    fixLat: real("fix_lat"),
    fixLon: real("fix_lon"),
    fixCount: integer("fix_count"),
    /** The real place: `g:<Google placeId>`, else `c:<lat>,<lon>` snapped to ~100 m. */
    placeKey: text("place_key"),
    /** Google's name for the place, when the export includes one (older Takeout). */
    googleName: text("google_name"),
    /** Browser import that wrote this row; lets a replace keep old rows until it finishes. */
    importJobId: text("import_job_id"),
  },
  (t) => [
    index("visits_tenant_date_idx").on(t.tenant, t.date),
    index("visits_tenant_place_key_idx").on(t.tenant, t.placeKey),
    index("visits_place_id_idx").on(t.placeId),
    index("visits_tenant_source_idx").on(t.tenant, t.sourceId),
    index("visits_tenant_cluster_idx").on(t.tenant, t.cluster),
    // Substring search (searchTenant) on a space-separated copy of each column.
    // The padding gives pg_trgm trigrams to match even a two-character term.
    index("visits_cluster_trgm_idx").using(
      "gin",
      sql`regexp_replace(lower(${t.cluster}), '(.)', '\\1 ', 'g') gin_trgm_ops`,
    ),
    index("visits_semantic_type_trgm_idx").using(
      "gin",
      sql`regexp_replace(lower(${t.semanticType}), '(.)', '\\1 ', 'g') gin_trgm_ops`,
    ),
    index("visits_google_name_trgm_idx").using(
      "gin",
      sql`regexp_replace(lower(${t.googleName}), '(.)', '\\1 ', 'g') gin_trgm_ops`,
    ),
  ],
);

export const activities = pgTable(
  "activities",
  {
    id: serial("id").primaryKey(),
    tenant: text("tenant").notNull().default("personal"),
    sourceId: text("source_id"),
    start: text("start").notNull(),
    end: text("end").notNull(),
    date: text("date").notNull(),
    startLat: real("start_lat").notNull(),
    startLon: real("start_lon").notNull(),
    endLat: real("end_lat").notNull(),
    endLon: real("end_lon").notNull(),
    mode: text("mode").notNull(),
    distanceMeters: real("distance_meters").notNull(),
    durationMinutes: real("duration_minutes").notNull(),
    path: jsonb("path").$type<PathPoint[]>(),
    /** Google's label when GPS detection changed `mode` (null when it did not). */
    googleMode: text("google_mode"),
    /** Why `mode` was changed, or a "might be a train" hint when `confidence` is medium. */
    modeDetail: jsonb("mode_detail").$type<ModeDetection>(),
    /** Line along the railway between the fixes, for detected or labelled trains. */
    railGeometry: jsonb("rail_geometry").$type<[number, number][]>(),
    /** Browser import that wrote this row; lets a replace keep old rows until it finishes. */
    importJobId: text("import_job_id"),
  },
  (t) => [
    index("activities_tenant_date_idx").on(t.tenant, t.date),
    index("activities_mode_idx").on(t.mode),
    index("activities_tenant_source_idx").on(t.tenant, t.sourceId),
  ],
);

export const dayStats = pgTable(
  "day_stats",
  {
    tenant: text("tenant").notNull().default("personal"),
    date: text("date").notNull(),
    totalDistanceMiles: real("total_distance_miles").notNull(),
    modes: jsonb("modes").$type<Record<string, number>>().notNull(),
    clusters: jsonb("clusters").$type<string[]>().notNull(),
    visitCount: integer("visit_count").notNull(),
    activityCount: integer("activity_count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenant, t.date] })],
);

export const analyticsCache = pgTable(
  "analytics_cache",
  {
    tenant: text("tenant").notNull().default("personal"),
    key: text("key").notNull(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenant, t.key] })],
);

export const routeCache = pgTable("route_cache", {
  key: text("key").primaryKey(),
  geometry: jsonb("geometry").$type<[number, number][]>().notNull(),
  steps: jsonb("steps").$type<RouteStep[]>().notNull().default([]),
});

export const placeCache = pgTable(
  "place_cache",
  {
    placeId: text("place_id").primaryKey(),
    name: text("name").notNull(),
    address: text("address").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [uniqueIndex("place_cache_place_id_uidx").on(t.placeId)],
);

export const placeLabels = pgTable(
  "place_labels",
  {
    tenant: text("tenant").notNull(),
    placeKey: text("place_key").notNull(),
    label: text("label").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    favourite: boolean("favourite").notNull().default(false),
    color: text("color").$type<PlaceColorToken | null>(),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenant, t.placeKey] }),
    index("place_labels_label_trgm_idx").using(
      "gin",
      sql`regexp_replace(lower(${t.label}), '(.)', '\\1 ', 'g') gin_trgm_ops`,
    ),
  ],
);

/**
 * A place the user has folded into another. `placeKey` counts as `intoKey` when we
 * read. Visits stay as imported, so the same export does not split the place again.
 */
export const placeMerges = pgTable(
  "place_merges",
  {
    tenant: text("tenant").notNull(),
    placeKey: text("place_key").notNull(),
    intoKey: text("into_key").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenant, t.placeKey] }),
    index("place_merges_tenant_into_idx").on(t.tenant, t.intoKey),
  ],
);

/**
 * Saved filter views (Hotspots and Day Trips URL queries). Tenant-scoped so they
 * sync across a person's devices; local-only until storage consent is allowed.
 */
export const filterPresets = pgTable(
  "filter_presets",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    name: text("name").notNull(),
    path: text("path").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("filter_presets_tenant_name_uidx").on(t.tenant, t.name),
    index("filter_presets_tenant_updated_idx").on(t.tenant, t.updatedAt),
  ],
);

export type FilterPresetRow = typeof filterPresets.$inferSelect;

export const namedTrips = pgTable(
  "named_trips",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    name: text("name").notNull(),
    start: text("start").notNull(),
    end: text("end").notNull(),
    dates: jsonb("dates").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("named_trips_tenant_idx").on(t.tenant)],
);

export const lifeChapters = pgTable(
  "life_chapters",
  {
    id: text("id").primaryKey(),
    tenant: text("tenant").notNull(),
    name: text("name").notNull(),
    start: text("start").notNull(),
    end: text("end").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("life_chapters_tenant_idx").on(t.tenant)],
);

/**
 * The user's notes and transport-mode fixes. Keyed by the item's start time, not its row
 * id, so they still apply after the same export is imported again.
 */
export const timelineOverrides = pgTable(
  "timeline_overrides",
  {
    tenant: text("tenant").notNull(),
    kind: text("kind").notNull().$type<"visit" | "activity">(),
    itemStart: text("item_start").notNull(),
    note: text("note"),
    mode: text("mode"),
    /** A stay moved to another place (replayed onto the row after each import). */
    lat: real("lat"),
    lon: real("lon"),
    placeKey: text("place_key"),
    /** Corrected times for a stay; the row's start becomes new_start. */
    newStart: text("new_start"),
    newEnd: text("new_end"),
    /** A car journey counted as business mileage, and what it was for. */
    business: boolean("business"),
    purpose: text("purpose"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenant, t.kind, t.itemStart] })],
);

export type TimelineOverrideRow = typeof timelineOverrides.$inferSelect;

/**
 * Stays and journeys the user hid. The row is moved here (as JSON) so every read
 * skips it, Restore can put it back, and a re-import that brings it back drops it.
 */
export const hiddenItems = pgTable(
  "hidden_items",
  {
    tenant: text("tenant").notNull(),
    kind: text("kind").notNull().$type<"visit" | "activity">(),
    itemStart: text("item_start").notNull(),
    date: text("date").notNull(),
    row: jsonb("row").notNull().$type<Record<string, unknown>>(),
    hiddenAt: timestamp("hidden_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenant, t.kind, t.itemStart] }), index("hidden_items_tenant_date_idx").on(t.tenant, t.date)],
);

export type HiddenItemRow = typeof hiddenItems.$inferSelect;

/** Saved map camera (lng/lat, not lat/lon) for MapLibre jumpTo. */
export type MapBookmark = {
  id: string;
  name: string;
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
};

export const userSettings = pgTable("user_settings", {
  tenant: text("tenant").primaryKey(),
  distanceUnit: text("distance_unit").notNull().$type<DistanceUnit>().default("mi"),
  timezone: text("timezone"),
  monthlyRecapEnabled: boolean("monthly_recap_enabled").notNull().default(false),
  monthlyRecapLastYm: text("monthly_recap_last_ym"),
  mapBookmarks: jsonb("map_bookmarks").$type<MapBookmark[]>().notNull().default([]),
  mapTileDarkUrl: text("map_tile_dark_url"),
  mapTileLightUrl: text("map_tile_light_url"),
  /** Delete location history older than this many years (null keeps everything). */
  retentionYears: integer("retention_years"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  tenant: text("tenant").primaryKey(),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  status: text("status").notNull().$type<SubscriptionStatus>().default("none"),
  priceId: text("price_id"),
  currentPeriodEnd: timestamp("current_period_end"),
  graceUntil: timestamp("grace_until"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  processedAt: timestamp("processed_at").notNull().defaultNow(),
});

/** Operator kill switches. Not a tenant table. App-layer staff gate. */
export const opsFlags = pgTable("ops_flags", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

/** Staff action log. Not a tenant table. Meta is ids/counts/flag keys only. */
export const opsAudit = pgTable(
  "ops_audit",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    action: text("action").notNull(),
    targetUserId: text("target_user_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ops_audit_created_at_idx").on(t.createdAt), index("ops_audit_actor_idx").on(t.actorUserId)],
);

export type RouteStep = {
  name: string;
  distance_meters: number;
  duration_seconds: number;
  direction: string;
  geometry: [number, number][];
};

export type VisitRow = typeof visits.$inferSelect;
export type ActivityRow = typeof activities.$inferSelect;
export type DayStatsRow = typeof dayStats.$inferSelect;
export type DataSourceRow = typeof dataSources.$inferSelect;
export type ImportJobRow = typeof importJobs.$inferSelect;
export type ExportJobRow = typeof exportJobs.$inferSelect;
export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type UserSettingsRow = typeof userSettings.$inferSelect;

/** Resolve the data tenant for an authenticated app user. */
export function tenantForUser(user: {
  id: string;
  role?: string | null;
}): TenantId {
  return user.role === "demo" ? "demo" : user.id;
}

export function canWriteAsRole(role: string | null | undefined): boolean {
  return role !== "demo";
}

/** Owner/staff roles that skip the Stripe import gate. Not a tenant bypass. */
export function isStaffRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "developer";
}

/** Admins may mutate operator data. Developers are read-only on `/api/admin/*`. */
export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin";
}

export * from "./brim-schema.js";
