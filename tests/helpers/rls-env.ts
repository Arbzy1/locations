import { neon } from "@neondatabase/serverless";

/** CI sets this so a missing database or role fails the run instead of skipping the tests. */
const required = process.env.RLS_REQUIRED === "1";

/**
 * These tests write and delete rows, so they only use the throwaway database that
 * scripts/ci-db makes. Never DATABASE_URL or `.env`: on a developer's machine those can
 * point at production.
 */
export function rlsDatabaseUrl(): string {
  const url = process.env.CI_DB_OWNER_URL?.trim() ?? "";
  if (!url && required) throw new Error("RLS_REQUIRED is set but CI_DB_OWNER_URL is missing");
  return url;
}

export function rlsSql() {
  const url = rlsDatabaseUrl();
  if (!url) throw new Error("CI_DB_OWNER_URL is required for RLS tests");
  return neon(url);
}

type NeonSql = ReturnType<typeof neon>;
type NeonQuery = ReturnType<NeonSql>;
type AppRoleMode = "direct" | "set-role" | "unavailable";

let appRoleMode: AppRoleMode | null = null;

/**
 * Leak tests must run as a NOBYPASSRLS role. Local `.env` is often `neondb_owner`
 * (BYPASSRLS). If `locations_app` exists, GRANT + SET LOCAL ROLE so FORCE RLS applies.
 * Table grants are left to the migrations, so a migration that forgets one fails here.
 */
export async function prepareRlsAppRole(sql: NeonSql): Promise<AppRoleMode> {
  const mode = await resolveRlsAppRole(sql);
  if (mode === "unavailable" && required) throw new Error("RLS_REQUIRED is set but locations_app cannot be used");
  return mode;
}

async function resolveRlsAppRole(sql: NeonSql): Promise<AppRoleMode> {
  if (appRoleMode) return appRoleMode;
  const me = await sql`SELECT rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
  if (!Boolean(me[0]?.bypass)) {
    appRoleMode = "direct";
    return appRoleMode;
  }
  const exists = await sql`
    SELECT 1 AS ok FROM pg_roles WHERE rolname = 'locations_app' AND NOT rolbypassrls
  `;
  if (!exists.length) {
    appRoleMode = "unavailable";
    return appRoleMode;
  }
  try {
    await sql`GRANT locations_app TO CURRENT_USER`;
    appRoleMode = "set-role";
    return appRoleMode;
  } catch {
    appRoleMode = "unavailable";
    return appRoleMode;
  }
}

export async function rlsTransaction(sql: NeonSql, queries: NeonQuery[]) {
  const mode = await prepareRlsAppRole(sql);
  if (mode === "unavailable") {
    throw new Error("NOBYPASSRLS role is unavailable for RLS leak tests");
  }
  if (mode === "set-role") {
    const results = await sql.transaction([sql`SET LOCAL ROLE locations_app`, ...queries]);
    return results.slice(1);
  }
  return sql.transaction(queries);
}
