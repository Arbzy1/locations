import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import { compareTenant, restoreTenant, RESTORED_TABLES } from "../../../packages/db/src/restore-tenant";
import { rlsDatabaseUrl } from "@tests/helpers/rls-env";

const url = rlsDatabaseUrl();

describe.skipIf(!url)("restoring one account (throwaway database)", () => {
  it("puts an account back as it was, leaves others alone, and undoes itself on failure", async () => {
    const pool = new Pool({ connectionString: url });
    const [from, to] = await Promise.all([pool.connect(), pool.connect()]);
    const id = `rls-restore-${randomUUID()}`;
    const other = `rls-restore-other-${randomUUID()}`;
    // The "past" lives in its own schema, so one database can play both branches.
    const past = `past_${randomUUID().replaceAll("-", "")}`;
    const rows = async () => {
      const out: Record<string, unknown[]> = {};
      for (const t of [...RESTORED_TABLES, "user"]) {
        const res = await to.query(
          `SELECT to_jsonb(t) AS r FROM public."${t}" t WHERE ${t === "user" ? "id" : "tenant"} = $1 ORDER BY to_jsonb(t)::text`,
          [id],
        );
        out[t] = res.rows.map((r) => r.r);
      }
      return out;
    };
    try {
      await to.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'Test', $2)`, [id, `${id}@example.test`]);
      for (const tenant of [id, other]) {
        await to.query(`INSERT INTO data_sources (id, tenant, label) VALUES ($1, $2, 'Phone')`, [randomUUID(), tenant]);
        await to.query(
          `INSERT INTO visits (tenant, start, "end", date, lat, lon, cluster, semantic_type, duration_minutes)
           SELECT $1, n::text, n::text, '2024-01-01', 10.123456, 20.654321, 'c', 'Unknown', n FROM generate_series(1, 1201) n`,
          [tenant],
        );
        await to.query(
          `INSERT INTO activities (tenant, start, "end", date, start_lat, start_lon, end_lat, end_lon, mode, distance_meters, duration_minutes, path)
           VALUES ($1, 'a', 'b', '2024-01-01', 10, 20, 11, 21, 'walking', 1500.5, 20, '[[10, 20], [11, 21]]')`,
          [tenant],
        );
      }
      const vehicle = randomUUID();
      await to.query(`INSERT INTO brim_vehicles (id, tenant, kind, propulsion) VALUES ($1, $2, 'car', 'petrol')`, [vehicle, id]);
      await to.query(`INSERT INTO brim_settings (tenant, default_vehicle_id) VALUES ($1, $2)`, [id, vehicle]);
      const before = await rows();
      expect(before.visits).toHaveLength(1201);

      await to.query(`CREATE SCHEMA ${past}`);
      for (const t of [...RESTORED_TABLES, "user", "account", "two_factor", "passkey"]) {
        await to.query(`CREATE TABLE ${past}."${t}" AS SELECT * FROM public."${t}" WHERE ${t === "user" ? "id" : t === "account" || t === "two_factor" || t === "passkey" ? "user_id" : "tenant"} = $1`, [id]);
      }
      await from.query(`SET search_path TO ${past}`);

      // The accident: the user is gone, most rows with them, and a new one has appeared.
      await to.query(`DELETE FROM visits WHERE tenant = $1 AND start <> '1'`, [id]);
      await to.query(`DELETE FROM brim_vehicles WHERE tenant = $1`, [id]);
      await to.query(`DELETE FROM "user" WHERE id = $1`, [id]);
      await to.query(`INSERT INTO data_sources (id, tenant, label) VALUES ($1, $2, 'Added later')`, [randomUUID(), id]);

      await expect(restoreTenant(from, to, id)).rejects.toThrow(/--with-login/);
      expect((await rows()).visits).toHaveLength(1);

      await restoreTenant(from, to, id, { withLogin: true });
      expect(await rows()).toEqual(before);
      expect((await compareTenant(from, to, id)).every((c) => c.from === c.to)).toBe(true);
      const others = await to.query(`SELECT count(*)::int AS n FROM visits WHERE tenant = $1`, [other]);
      expect(others.rows[0].n).toBe(1201);

      await expect(restoreTenant(from, to, other)).rejects.toThrow(/no timeline/);
    } finally {
      await from.query("RESET search_path");
      await to.query(`DROP SCHEMA IF EXISTS ${past} CASCADE`);
      for (const t of [...RESTORED_TABLES].reverse()) await to.query(`DELETE FROM "${t}" WHERE tenant = ANY($1)`, [[id, other]]);
      await to.query(`DELETE FROM "user" WHERE id = $1`, [id]);
      from.release();
      to.release();
      await pool.end();
    }
  });
});
