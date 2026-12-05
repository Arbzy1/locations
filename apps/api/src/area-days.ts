/** Most cells one days-in-area request may name (a big borough or city has a few hundred). */
export const AREA_DAY_CELLS_MAX = 5000;
export type AreaDayCells = { stays: [number, number][]; passes: [number, number][] };

function cellList(raw: unknown): [number, number][] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: [number, number][] = [];
  for (const c of raw) {
    if (!Array.isArray(c) || c.length !== 2) return null;
    const [lat, lon] = c.map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    out.push([lat, lon]);
  }
  return out;
}

/** Validate `{ stays, passes }`: the map cells (from /api/areas/points) inside one area. */
export function checkAreaDayCells(body: unknown): { ok: true; value: AreaDayCells } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "JSON body required" };
  const b = body as Record<string, unknown>;
  const stays = cellList(b.stays);
  const passes = cellList(b.passes);
  if (!stays || !passes) return { ok: false, error: "stays and passes must be lists of [lat, lon]" };
  if (stays.length + passes.length > AREA_DAY_CELLS_MAX) return { ok: false, error: `At most ${AREA_DAY_CELLS_MAX} cells` };
  return { ok: true, value: { stays, passes } };
}
