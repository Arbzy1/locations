import { tenantForUser, withTenant } from "@locations/db";
import type { Env } from "./env";
import { CRON_CONCURRENCY, retentionCandidates } from "./cron-eligibility";
import { applyRetention, getDb, getUserSettings, mapLimit } from "./services";

/**
 * Monthly cron: for every account that chose to keep only the last N years, delete
 * older history. Logs counts only, never dates or places.
 *
 * Only accounts with a retention window are selected (one eligibility query,
 * see cron-eligibility.ts); the rest cost no tenant transaction. Eligible
 * accounts run with bounded concurrency and one failing tenant does not stop
 * the others.
 */
export async function runRetention(
  env: Env,
  now = new Date(),
): Promise<{ trimmed: number; failures: number }> {
  const db = getDb(env);
  let trimmed = 0;
  let failures = 0;
  try {
    const candidates = await retentionCandidates(db);
    await mapLimit(candidates, CRON_CONCURRENCY, async (u) => {
      const tenant = tenantForUser({ id: u.id, role: u.role });
      if (!tenant || tenant === "demo") return;
      try {
        const removed = await withTenant(db, tenant, async (tx) => {
          // Deleting is final: read the choice again in case it changed since the list was made.
          const { retentionYears } = await getUserSettings(tx, tenant);
          if (!retentionYears) return 0;
          const result = await applyRetention(tx, tenant, retentionYears, now);
          return result.visitCount + result.activityCount;
        });
        if (removed > 0) trimmed += 1;
      } catch {
        failures += 1;
      }
    });
  } finally {
    await (db as { $client?: { end?: () => Promise<void> } }).$client?.end?.();
  }
  console.log(JSON.stringify({ kind: "retention", accountsTrimmed: trimmed, failures }));
  return { trimmed, failures };
}
