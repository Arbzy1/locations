/**
 * Business mileage from real Timeline car journeys in one UK tax year. The business
 * flag and purpose live on the journey's override, so they survive re-imports. The
 * HMRC sums are done by the caller with mileageReport() from @locations/brim/shared.
 */
import { activities, and, eq, inArray, sql, timelineOverrides, type TenantId } from "@locations/db";
import type { createDb } from "@locations/db";
import { ukTaxYearDates, ukTaxYearLabel, ukTaxYearOf } from "@locations/brim/shared";
import type { BusinessMark } from "./mileage-checks";

type Db = ReturnType<typeof createDb>;

/** Journeys one tax year can list; more than a car journey every hour of the year. */
const MILEAGE_ROWS_MAX = 5000;
/** Modes a mileage claim covers (motorcycling is stored as car). */
const ROAD_MODES = ["car"];

export type MileageRow = {
  start: string;
  end: string;
  date: string;
  distanceMeters: number;
  business: boolean;
  purpose: string | null;
  fromName: string | null;
  fromKey: string | null;
  toName: string | null;
  toKey: string | null;
};

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && "rows" in result) return (result as { rows: T[] }).rows;
  return [];
}

/**
 * Car journeys in the tax year, oldest first, with where each began and ended: the
 * stay that ended just before it and the one that started just after (same or next day).
 */
export async function listMileage(db: Db, tenant: TenantId, requestedYear: number | null) {
  const latest = await db
    .select({ date: sql<string | null>`max(${activities.date})` })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), inArray(activities.mode, ROAD_MODES)));
  const latestDate = latest[0]?.date ?? null;
  const latestTaxYear = latestDate ? ukTaxYearOf(latestDate) : null;
  const taxYear = requestedYear ?? latestTaxYear ?? ukTaxYearOf(new Date().toISOString().slice(0, 10));
  const { from, to } = ukTaxYearDates(taxYear);
  const result = await db.execute(sql`
    select a.start, a."end", a.date, a.distance_meters::float8 as "distanceMeters",
      coalesce(o.business, false) as business, o.purpose,
      fv.name as "fromName", fv.key as "fromKey", tv.name as "toName", tv.key as "toKey"
    from activities a
    left join timeline_overrides o
      on o.tenant = a.tenant and o.kind = 'activity' and o.item_start = a.start
    left join lateral (
      select coalesce(pl.label, v.google_name, nullif(v.semantic_type, 'Unknown')) as name,
        coalesce(v.place_key, v.cluster) as key
      from visits v
      left join place_labels pl on pl.tenant = v.tenant and pl.place_key = v.place_key and not pl.hidden
      where v.tenant = a.tenant
        and v.date between (a.date::date - 1)::text and a.date
        and v."end"::timestamptz <= a.start::timestamptz + interval '15 minutes'
      order by v."end"::timestamptz desc
      limit 1
    ) fv on true
    left join lateral (
      select coalesce(pl.label, v.google_name, nullif(v.semantic_type, 'Unknown')) as name,
        coalesce(v.place_key, v.cluster) as key
      from visits v
      left join place_labels pl on pl.tenant = v.tenant and pl.place_key = v.place_key and not pl.hidden
      where v.tenant = a.tenant
        and v.date between a.date and (a.date::date + 1)::text
        and v.start::timestamptz >= a."end"::timestamptz - interval '15 minutes'
      order by v.start::timestamptz asc
      limit 1
    ) tv on true
    where a.tenant = ${tenant}
      and a.mode in (${sql.join(ROAD_MODES.map((m) => sql`${m}`), sql`, `)})
      and a.date between ${from} and ${to}
    order by a.start::timestamptz
    limit ${MILEAGE_ROWS_MAX}
  `);
  const journeys = rowsOf<MileageRow>(result).map((r) => ({
    ...r,
    distanceMeters: Number(r.distanceMeters) || 0,
    business: r.business === true,
  }));
  return { taxYear, latestTaxYear, label: ukTaxYearLabel(taxYear), from, to, journeys, truncated: journeys.length >= MILEAGE_ROWS_MAX };
}

/** Mark car journeys as business (or not), with an optional purpose for all of them. */
export async function markBusinessJourneys(db: Db, tenant: TenantId, mark: BusinessMark) {
  const found = await db
    .select({ start: activities.start })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), inArray(activities.start, mark.starts), inArray(activities.mode, ROAD_MODES)));
  const starts = [...new Set(found.map((r) => r.start))];
  if (!starts.length) return { error: "No car journeys at those times" as const, status: 404 as const };
  const now = new Date();
  await db
    .insert(timelineOverrides)
    .values(
      starts.map((itemStart) => ({
        tenant,
        kind: "activity" as const,
        itemStart,
        business: mark.business,
        purpose: mark.purpose ?? null,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [timelineOverrides.tenant, timelineOverrides.kind, timelineOverrides.itemStart],
      set:
        mark.purpose === undefined
          ? { business: mark.business, updatedAt: now }
          : { business: mark.business, purpose: mark.purpose, updatedAt: now },
    });
  // A journey no longer business, with no purpose, note or mode fix, needs no row.
  await db
    .delete(timelineOverrides)
    .where(
      and(
        eq(timelineOverrides.tenant, tenant),
        eq(timelineOverrides.kind, "activity"),
        inArray(timelineOverrides.itemStart, starts),
        sql`${timelineOverrides.business} is not true and ${timelineOverrides.purpose} is null
          and ${timelineOverrides.note} is null and ${timelineOverrides.mode} is null`,
      ),
    );
  return { updated: starts.length, business: mark.business, purpose: mark.purpose };
}
