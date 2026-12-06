/**
 * Request checks for business mileage (pure, so the API imports them directly). Every
 * field is picked and checked one by one; nothing from a body is spread into a write.
 */
import { MILEAGE_PURPOSE_MAX } from "@locations/brim/shared";

type Check<T> = { ok: true; value: T } | { ok: false; error: string };

/** Most journeys one request can mark (a busy year of commutes fits in a few calls). */
export const MARK_MAX = 500;

export type BusinessMark = { starts: string[]; business: boolean; purpose?: string | null };

/** A tax year by its starting year, "2025" for 6 Apr 2025 to 5 Apr 2026. */
export function checkTaxYear(raw: string | undefined, today = new Date()): Check<number> {
  if (raw === undefined || raw === "") {
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth();
    const d = today.getUTCDate();
    return { ok: true, value: m > 3 || (m === 3 && d >= 6) ? y : y - 1 };
  }
  if (!/^\d{4}$/.test(raw)) return { ok: false, error: "taxYear must be a year like 2025" };
  const year = Number(raw);
  if (year < 2000 || year > 2100) return { ok: false, error: "taxYear is out of range" };
  return { ok: true, value: year };
}

export function checkBusinessMark(body: unknown): Check<BusinessMark> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "JSON body required" };
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.starts) || b.starts.length === 0) return { ok: false, error: "starts must list journeys" };
  if (b.starts.length > MARK_MAX) return { ok: false, error: `At most ${MARK_MAX} journeys at once` };
  const starts: string[] = [];
  for (const s of b.starts) {
    if (typeof s !== "string" || !s || s.length > 40) return { ok: false, error: "Each start must be a journey time" };
    starts.push(s);
  }
  if (typeof b.business !== "boolean") return { ok: false, error: "business must be true or false" };
  const value: BusinessMark = { starts: [...new Set(starts)], business: b.business };
  if (b.purpose !== undefined) {
    if (b.purpose !== null && typeof b.purpose !== "string") return { ok: false, error: "purpose must be text" };
    const purpose = typeof b.purpose === "string" ? b.purpose.trim().slice(0, MILEAGE_PURPOSE_MAX) : "";
    value.purpose = purpose || null;
  }
  return { ok: true, value };
}
