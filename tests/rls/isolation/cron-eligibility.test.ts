import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  prepareRlsAppRole,
  rlsDatabaseUrl,
  rlsSql,
  rlsTransaction,
} from "@tests/helpers/rls-env";

const url = rlsDatabaseUrl();

/**
 * Migration 0029 (issue #106): app.cron = 'eligibility' may SELECT the
 * three eligibility tables across tenants, and nothing else. Writes still
 * need the tenant GUC, and location history stays tenant-only.
 */
describe.skipIf(!url)("cron eligibility SELECT policy (throwaway database)", () => {
  it("reads eligibility tables cross-tenant, cannot write, cannot read visits", async ({ skip }) => {
    const sql = rlsSql();
    if ((await prepareRlsAppRole(sql)) === "unavailable") {
      skip();
      return;
    }
    const tenant = `rls-cron-${randomUUID()}`;
    try {
      await rlsTransaction(sql, [
        sql`SELECT set_config('app.tenant', ${tenant}, true)`,
        sql`INSERT INTO user_settings (tenant, retention_years) VALUES (${tenant}, 2)`,
      ]);

      // With the cron GUC and no tenant GUC, eligibility rows are visible.
      const seen = await rlsTransaction(sql, [
        sql`SELECT set_config('app.cron', 'eligibility', true)`,
        sql`SELECT tenant FROM user_settings WHERE tenant = ${tenant}`,
        sql`SELECT count(*)::int AS n FROM visits WHERE tenant = ${tenant}`,
      ]);
      expect((seen[1] as unknown[]).length).toBe(1);
      expect(Number((seen[2] as { n: number }[])[0]?.n)).toBe(0);

      // Without the cron GUC, still fail closed.
      const hidden = await rlsTransaction(sql, [
        sql`SELECT set_config('app.tenant', '', true)`,
        sql`SELECT tenant FROM user_settings WHERE tenant = ${tenant}`,
      ]);
      expect((hidden[1] as unknown[]).length).toBe(0);

      // The cron GUC does not allow writes: UPDATE matches no rows.
      const updated = await rlsTransaction(sql, [
        sql`SELECT set_config('app.cron', 'eligibility', true)`,
        sql`UPDATE user_settings SET retention_years = 9 WHERE tenant = ${tenant} RETURNING tenant`,
      ]);
      expect((updated[1] as unknown[]).length).toBe(0);
    } finally {
      await rlsTransaction(sql, [
        sql`SELECT set_config('app.tenant', ${tenant}, true)`,
        sql`DELETE FROM user_settings WHERE tenant = ${tenant}`,
      ]);
    }
  });
});
