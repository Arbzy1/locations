import { neon } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { BAND_HOURS, stayInBand, type HeatmapBand } from "@locations/api/services";
import { rlsDatabaseUrl } from "@tests/helpers/rls-env";

const url = rlsDatabaseUrl();
const bands = Object.keys(BAND_HOURS) as HeatmapBand[];

/** Reads nothing from any table: it needs a real Postgres for the date arithmetic. */
describe.skipIf(!url)("heatmap time of day (throwaway database)", () => {
  async function bandsFor(start: string, end: string, timezone = "UTC") {
    const db = drizzle(neon(url));
    const cols = bands.map((b) => sql`${stayInBand(sql`${start}::text`, sql`${end}::text`, timezone, b)} as ${sql.identifier(b)}`);
    const res = await db.execute(sql`select ${sql.join(cols, sql`, `)}`);
    return bands.filter((b) => (res.rows[0] as Record<string, boolean>)[b]);
  }

  it("counts a night at home that began in the evening", async () => {
    expect(await bandsFor("2024-03-10T20:00:00Z", "2024-03-11T04:00:00Z")).toEqual(["evening", "night"]);
  });

  it("keeps a short stay in its own band, with the start included and the end not", async () => {
    expect(await bandsFor("2024-03-10T12:00:00Z", "2024-03-10T17:00:00Z")).toEqual(["daytime"]);
    expect(await bandsFor("2024-03-10T01:00:00Z", "2024-03-10T02:00:00Z")).toEqual(["night"]);
    expect(await bandsFor("2024-03-10T22:00:00Z", "2024-03-10T22:00:00Z")).toEqual(["night"]);
    expect(await bandsFor("2024-03-10T05:00:00Z", "2024-03-10T05:00:00Z")).toEqual(["morning"]);
  });

  it("matches every band for a stay of more than a day", async () => {
    expect(await bandsFor("2024-03-10T13:00:00Z", "2024-03-12T13:00:00Z")).toEqual(bands);
  });

  it("uses the account's own clock, summer time included", async () => {
    expect(await bandsFor("2024-07-10T21:15:00Z", "2024-07-10T21:45:00Z", "Europe/London")).toEqual(["night"]);
    expect(await bandsFor("2024-01-10T21:15:00Z", "2024-01-10T21:45:00Z", "Europe/London")).toEqual(["evening"]);
  });
});
