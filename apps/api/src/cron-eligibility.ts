import {
  and,
  eq,
  exportJobs,
  importJobs,
  lt,
  ne,
  or,
  sql,
  user,
  userSettings,
} from "@locations/db";
import type { getDb } from "./services";

type Db = ReturnType<typeof getDb>;

/**
 * Cron eligibility reads (issue #106).
 *
 * The cron jobs used to read every user and open one tenant transaction
 * each, mostly to discover there was nothing to do. Instead each job now
 * asks one SQL query who actually needs work, then opens tenant
 * transactions only for those accounts, with bounded concurrency.
 *
 * user_settings, export_jobs and import_jobs are FORCE RLS tenant tables,
 * so a cross-tenant eligibility SELECT only works inside a transaction
 * that sets app.cron = 'eligibility'. Migration 0029 adds a SELECT-only
 * policy for exactly that GUC on exactly those three tables; writes still
 * require the tenant GUC through withTenant, and no request path sets
 * app.cron. Only eligibility columns are selected here: tenant ids, role,
 * email (recap only), and the flags that decide eligibility. No location
 * data, place names or job payloads.
 *
 * Deploy order matters: migration 0029 must be applied before or with the
 * Worker deploy, or these queries return no rows and the jobs do nothing.
 */
export const CRON_CONCURRENCY = 4;

async function withCronEligibility<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof db.transaction !== "function") return fn(db);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.cron', 'eligibility', true)`);
    return fn(tx as unknown as Db);
  });
}

export type RetentionCandidate = { id: string; role: string | null; retentionYears: number };

/** Accounts that chose a retention window. Everyone else costs no round trip. */
export async function retentionCandidates(db: Db): Promise<RetentionCandidate[]> {
  return withCronEligibility(db, async (tx) => {
    const rows = await tx
      .select({ id: user.id, role: user.role, retentionYears: userSettings.retentionYears })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.tenant, user.id))
      .where(and(sql`${userSettings.retentionYears} is not null`, or(sql`${user.role} is null`, ne(user.role, "demo"))));
    return rows.filter(
      (r): r is RetentionCandidate => typeof r.retentionYears === "number" && r.retentionYears > 0,
    );
  });
}

export type RecapCandidate = { id: string; email: string; role: string | null };

/** Accounts with the monthly recap on that have not had this month's yet. */
export async function recapCandidates(db: Db, monthYm: string): Promise<RecapCandidate[]> {
  return withCronEligibility(db, async (tx) => {
    const rows = await tx
      .select({ id: user.id, email: user.email, role: user.role })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.tenant, user.id))
      .where(
        and(
          eq(userSettings.monthlyRecapEnabled, true),
          or(
            sql`${userSettings.monthlyRecapLastYm} is null`,
            ne(userSettings.monthlyRecapLastYm, monthYm),
          ),
          or(sql`${user.role} is null`, ne(user.role, "demo")),
        ),
      );
    return rows.filter((r): r is RecapCandidate => Boolean(r.email));
  });
}

/** Tenants with an export or import job old enough for housekeeping to act on. */
export async function housekeepingTenants(
  db: Db,
  readyExportCutoff: Date,
  stuckCutoff: Date,
): Promise<string[]> {
  return withCronEligibility(db, async (tx) => {
    const exportRows = await tx
      .selectDistinct({ tenant: exportJobs.tenant })
      .from(exportJobs)
      .where(
        or(
          and(eq(exportJobs.status, "ready"), lt(exportJobs.updatedAt, readyExportCutoff)),
          and(
            or(eq(exportJobs.status, "pending"), eq(exportJobs.status, "processing")),
            lt(exportJobs.updatedAt, stuckCutoff),
          ),
        ),
      );
    const importRows = await tx
      .selectDistinct({ tenant: importJobs.tenant })
      .from(importJobs)
      .where(
        and(
          or(eq(importJobs.status, "pending"), eq(importJobs.status, "processing")),
          lt(importJobs.updatedAt, stuckCutoff),
        ),
      );
    const tenants = new Set<string>();
    for (const row of [...exportRows, ...importRows]) {
      if (row.tenant && row.tenant !== "demo") tenants.add(row.tenant);
    }
    return [...tenants];
  });
}
