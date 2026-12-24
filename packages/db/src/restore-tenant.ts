/**
 * Copies one account's rows from one database branch to another, replacing what is there.
 * Full guide: docs/engineering/runbooks/restore-tenant.md
 *
 *   RESTORE_FROM_URL=... RESTORE_TO_URL=... npm run db:restore-tenant -- --tenant <id>
 *   ... --apply        write (without it, only counts rows)
 *   ... --with-login   also bring back a deleted user, their sign-in methods and 2FA
 *
 * It never reads .env files: on some machines those point at production.
 */
import { Pool, type PoolClient } from "@neondatabase/serverless";
import { pathToFileURL } from "node:url";

/** Parents before children. `subscriptions` is left out: Stripe is the record for those. */
export const RESTORED_TABLES = [
  "data_sources",
  "import_jobs",
  "export_jobs",
  "visits",
  "activities",
  "day_stats",
  "analytics_cache",
  "place_labels",
  "place_merges",
  "filter_presets",
  "named_trips",
  "life_chapters",
  "timeline_overrides",
  "hidden_items",
  "user_settings",
  "brim_vehicles",
  "brim_tariffs",
  "brim_calibrations",
  "brim_fill_ups",
  "brim_journeys",
  "brim_settings",
  "brim_saved_places",
] as const;

/** Sign-in rows, by the column that holds the user id. Old sessions stay dead. */
const LOGIN_TABLES = [
  ["user", "id"],
  ["account", "user_id"],
  ["two_factor", "user_id"],
  ["passkey", "user_id"],
] as const;

const BATCH = 500;
type Client = Pick<PoolClient, "query">;
type Counts = { table: string; from: number; to: number }[];

async function count(db: Client, table: string, column: string, id: string): Promise<number> {
  const res = await db.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "${column}" = $1`, [id]);
  return Number(res.rows[0].n);
}

/** Row counts on both sides, for a person to check before anything is written. */
export async function compareTenant(from: Client, to: Client, tenant: string): Promise<Counts> {
  const counts: Counts = [];
  for (const table of RESTORED_TABLES) {
    counts.push({
      table,
      from: await count(from, table, "tenant", tenant),
      to: await count(to, table, "tenant", tenant),
    });
  }
  return counts;
}

async function copyRows(from: Client, to: Client, table: string, column: string, id: string) {
  for (let offset = 0; ; offset += BATCH) {
    const res = await from.query(
      `SELECT to_jsonb(t) AS row FROM "${table}" t WHERE "${column}" = $1 ORDER BY ctid LIMIT ${BATCH} OFFSET ${offset}`,
      [id],
    );
    if (!res.rows.length) return;
    await to.query(`INSERT INTO "${table}" SELECT * FROM jsonb_populate_recordset(null::"${table}", $1::jsonb)`, [
      JSON.stringify(res.rows.map((r: { row: unknown }) => r.row)),
    ]);
  }
}

/** Replaces the account's rows in `to`. All or nothing: a failure leaves `to` as it was. */
export async function restoreTenant(from: Client, to: Client, tenant: string, opts: { withLogin?: boolean } = {}) {
  await from.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await to.query("BEGIN");
  try {
    // Row-level security applies to a role that cannot bypass it, so name the account.
    for (const db of [from, to]) await db.query("SELECT set_config('app.tenant', $1, true)", [tenant]);
    if (!(await count(from, "data_sources", "tenant", tenant)) && !(await count(from, "visits", "tenant", tenant))) {
      throw new Error("The source has no timeline for this account. Check the id and the time you branched from.");
    }
    if (tenant !== "demo" && !(await count(to, "user", "id", tenant))) {
      if (!opts.withLogin) throw new Error("This user no longer exists in the target. Add --with-login to bring them back.");
      for (const [table, column] of LOGIN_TABLES) await copyRows(from, to, table, column, tenant);
    }
    for (const table of [...RESTORED_TABLES].reverse()) {
      await to.query(`DELETE FROM "${table}" WHERE tenant = $1`, [tenant]);
    }
    for (const table of RESTORED_TABLES) await copyRows(from, to, table, "tenant", tenant);
    await to.query("COMMIT");
  } catch (err) {
    await to.query("ROLLBACK");
    throw err;
  } finally {
    await from.query("ROLLBACK");
  }
}

/** The branch a Neon URL points at: the pooled and direct hosts are the same database. */
export function databaseHost(url: string): string {
  return new URL(url).hostname.replace("-pooler.", ".");
}

async function main() {
  const argv = process.argv.slice(2);
  const tenant = argv[argv.indexOf("--tenant") + 1];
  const { RESTORE_FROM_URL: fromUrl, RESTORE_TO_URL: toUrl } = process.env;
  if (!argv.includes("--tenant") || !tenant || tenant.startsWith("--") || !fromUrl || !toUrl) {
    throw new Error("Set RESTORE_FROM_URL and RESTORE_TO_URL, then pass --tenant <id>. See the restore-tenant runbook.");
  }
  if (databaseHost(fromUrl) === databaseHost(toUrl)) throw new Error("Both URLs point at the same database branch.");

  const pools = [new Pool({ connectionString: fromUrl }), new Pool({ connectionString: toUrl })];
  const [from, to] = await Promise.all(pools.map((p) => p.connect()));
  try {
    console.log(`From ${databaseHost(fromUrl)}\nTo   ${databaseHost(toUrl)}`);
    console.table(await compareTenant(from, to, tenant));
    if (!argv.includes("--apply")) {
      console.log("Nothing was written. Check the two hosts and the counts, then add --apply.");
      return;
    }
    await restoreTenant(from, to, tenant, { withLogin: argv.includes("--with-login") });
    console.log("Restored. Counts now:");
    console.table(await compareTenant(from, to, tenant));
  } finally {
    from.release();
    to.release();
    await Promise.all(pools.map((p) => p.end()));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    // Only the message: a database error object can hold row values, which are locations.
    console.error(err instanceof Error ? err.message : "Restore failed.");
    process.exit(1);
  });
}
