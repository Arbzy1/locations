/**
 * UK business mileage from real Timeline journeys: tax-year dates, HMRC approved
 * mileage allowance per journey (45p then 25p after 10,000 miles, motorcycles 24p),
 * and the CSV a claim is made from. Pure, so the browser and the API agree.
 */

import { hmrcAmapPence } from './hmrc.js';

export type MileageVehicle = 'car' | 'motorcycle';

export const METRES_PER_MILE = 1609.344;
export const MILEAGE_PURPOSE_MAX = 120;

/** The tax year (by its starting year) a local date falls in: 6 April starts a new one. */
export function ukTaxYearOf(date: string): number {
  const year = Number(date.slice(0, 4));
  const monthDay = date.slice(5, 10);
  return monthDay >= '04-06' ? year : year - 1;
}

/** First and last local date of a tax year, both included. */
export function ukTaxYearDates(taxYear: number): { from: string; to: string } {
  return { from: `${taxYear}-04-06`, to: `${taxYear + 1}-04-05` };
}

/** "2025/26". */
export function ukTaxYearLabel(taxYear: number): string {
  return `${taxYear}/${String((taxYear + 1) % 100).padStart(2, '0')}`;
}

/** Miles to one decimal place, as claimed. */
export function claimMiles(distanceMeters: number): number {
  return Math.round((Math.max(0, distanceMeters) / METRES_PER_MILE) * 10) / 10;
}

export type MileageJourneyInput = {
  start: string;
  date: string;
  distanceMeters: number;
  business: boolean;
  purpose?: string | null;
  fromName?: string | null;
  toName?: string | null;
};

export type MileageLine = {
  start: string;
  date: string;
  fromName: string;
  toName: string;
  miles: number;
  purpose: string;
  /** "45p", "25p", "24p" or "45p/25p" when the journey crosses 10,000 miles. */
  rate: string;
  pence: number;
};

export type MileageReport = {
  lines: MileageLine[];
  businessMiles: number;
  journeys: number;
  pence: number;
  milesAt45: number;
  milesAt25: number;
  /** Business miles left at the higher rate this tax year (cars and vans). */
  milesLeftAtHigherRate: number;
};

/** Business journeys in time order, each priced with the miles claimed before it. */
export function mileageReport(journeys: MileageJourneyInput[], vehicle: MileageVehicle): MileageReport {
  const business = journeys.filter((j) => j.business).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const lines: MileageLine[] = [];
  let ytd = 0;
  let pence = 0;
  let milesAt45 = 0;
  let milesAt25 = 0;
  for (const j of business) {
    const miles = claimMiles(j.distanceMeters);
    const amap = hmrcAmapPence(miles, ytd, { kind: vehicle === 'motorcycle' ? 'motorcycle' : 'car' });
    const linePence = Math.round(amap.approvedPence);
    const rate =
      vehicle === 'motorcycle' ? '24p' : amap.crossedThreshold ? '45p/25p' : amap.bandMiles25 > 0 ? '25p' : '45p';
    lines.push({
      start: j.start,
      date: j.date,
      fromName: j.fromName ?? '',
      toName: j.toName ?? '',
      miles,
      purpose: j.purpose ?? '',
      rate,
      pence: linePence,
    });
    ytd = Math.round((ytd + miles) * 10) / 10;
    pence += linePence;
    milesAt45 += amap.bandMiles45;
    milesAt25 += amap.bandMiles25;
  }
  return {
    lines,
    businessMiles: ytd,
    journeys: lines.length,
    pence,
    milesAt45: Math.round(milesAt45 * 10) / 10,
    milesAt25: Math.round(milesAt25 * 10) / 10,
    milesLeftAtHigherRate: vehicle === 'motorcycle' ? 0 : Math.max(0, Math.round((10_000 - ytd) * 10) / 10),
  };
}

/** £12.34 from pence. */
export function poundsText(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

function csvCell(value: string | number): string {
  let text = String(value);
  // Spreadsheets run cells that start with these as formulas.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const MILEAGE_CSV_HEADER = ['Date', 'From', 'To', 'Miles', 'Purpose', 'Rate', 'Amount (£)'] as const;

/** The report as CSV, one business journey per line and a total line. */
export function mileageCsv(report: MileageReport): string {
  const rows: (string | number)[][] = [
    [...MILEAGE_CSV_HEADER],
    ...report.lines.map((l) => [l.date, l.fromName, l.toName, l.miles.toFixed(1), l.purpose, l.rate, (l.pence / 100).toFixed(2)]),
    ['Total', '', '', report.businessMiles.toFixed(1), '', '', (report.pence / 100).toFixed(2)],
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
