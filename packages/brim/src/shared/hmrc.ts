/** HMRC Approved Mileage Allowance Payments. Threshold is per tax year. */

import type { VehicleKind } from "./types.js";

export const HMRC_AMAP_THRESHOLD_MILES = 10_000;
/** Cars and vans, first 10,000 miles, from 6 April 2026. */
export const HMRC_AMAP_PENCE_FIRST = 55;
/** The same rate for tax years up to 2025/26. */
export const HMRC_AMAP_PENCE_FIRST_TO_2025 = 45;
export const HMRC_AMAP_PENCE_AFTER = 25;
export const HMRC_AMAP_MOTORCYCLE_PENCE = 24;
export const HMRC_AMAP_PASSENGER_PENCE = 5;

/** Pence a mile for the first 10,000 miles, by the tax year's starting year (2026 is 2026/27). */
export function hmrcFirstBandPence(taxYear: number): number {
  return taxYear >= 2026 ? HMRC_AMAP_PENCE_FIRST : HMRC_AMAP_PENCE_FIRST_TO_2025;
}

export type HmrcAmapOptions = {
  /** The tax year's starting year: the first band changed on 6 April 2026. */
  taxYear: number;
  kind?: VehicleKind | undefined;
  passengers?: number | undefined;
};

export function ukTaxYearStartUtc(nowIso: string): string {
  const now = new Date(nowIso);
  const year =
    now.getUTCMonth() > 3 || (now.getUTCMonth() === 3 && now.getUTCDate() >= 6)
      ? now.getUTCFullYear()
      : now.getUTCFullYear() - 1;
  return `${year}-04-06T00:00:00.000Z`;
}

export function hmrcAmapPence(
  journeyMiles: number,
  ytdMilesBefore: number,
  opts: HmrcAmapOptions,
): {
  approvedPence: number;
  bandMilesFirst: number;
  bandMilesAfter: number;
  motorcycleMiles?: number;
  passengerPence?: number;
  crossedThreshold: boolean;
} {
  const passengers = Math.max(0, Math.floor(opts.passengers ?? 0));
  const passengerPence = passengers > 0 ? journeyMiles * HMRC_AMAP_PASSENGER_PENCE * passengers : 0;

  if (opts.kind === "motorcycle") {
    return {
      approvedPence: journeyMiles * HMRC_AMAP_MOTORCYCLE_PENCE + passengerPence,
      bandMilesFirst: 0,
      bandMilesAfter: 0,
      motorcycleMiles: journeyMiles,
      ...(passengerPence > 0 ? { passengerPence } : {}),
      crossedThreshold: false,
    };
  }

  const remainingAtFirst = Math.max(0, HMRC_AMAP_THRESHOLD_MILES - ytdMilesBefore);
  const bandMilesFirst = Math.min(journeyMiles, remainingAtFirst);
  const bandMilesAfter = Math.max(0, journeyMiles - remainingAtFirst);
  return {
    approvedPence:
      bandMilesFirst * hmrcFirstBandPence(opts.taxYear) +
      bandMilesAfter * HMRC_AMAP_PENCE_AFTER +
      passengerPence,
    bandMilesFirst,
    bandMilesAfter,
    ...(passengerPence > 0 ? { passengerPence } : {}),
    crossedThreshold: bandMilesFirst > 0 && bandMilesAfter > 0,
  };
}
