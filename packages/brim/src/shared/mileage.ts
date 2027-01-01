/**
 * UK business mileage from real Timeline journeys: tax-year dates, HMRC approved
 * mileage allowance per journey (55p, or 45p up to 2025/26, then 25p after 10,000 miles; motorcycles 24p),
 * and the CSV a claim is made from. Pure, so the browser and the API agree.
 */

import { hmrcAmapPence, hmrcFirstBandPence } from './hmrc.js';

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
  /** "55p" ("45p" up to 2025/26), "25p", "24p" or "55p/25p" when the journey crosses 10,000 miles. */
  rate: string;
  pence: number;
};

export type MileageReport = {
  lines: MileageLine[];
  businessMiles: number;
  journeys: number;
  pence: number;
  /** Pence a mile for the first 10,000 miles of this tax year (cars and vans). */
  firstPence: number;
  milesAtFirst: number;
  milesAt25: number;
  /** Business miles left at the higher rate this tax year (cars and vans). */
  milesLeftAtHigherRate: number;
};

/** One tax year's business journeys in time order, each priced with the miles claimed before it. */
export function mileageReport(
  journeys: MileageJourneyInput[],
  vehicle: MileageVehicle,
  taxYear: number,
): MileageReport {
  const firstPence = hmrcFirstBandPence(taxYear);
  const business = journeys.filter((j) => j.business).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const lines: MileageLine[] = [];
  let ytd = 0;
  let pence = 0;
  let milesAtFirst = 0;
  let milesAt25 = 0;
  for (const j of business) {
    const miles = claimMiles(j.distanceMeters);
    const amap = hmrcAmapPence(miles, ytd, { kind: vehicle === 'motorcycle' ? 'motorcycle' : 'car', taxYear });
    const linePence = Math.round(amap.approvedPence);
    const rate =
      vehicle === 'motorcycle'
        ? '24p'
        : amap.crossedThreshold
          ? `${firstPence}p/25p`
          : amap.bandMilesAfter > 0
            ? '25p'
            : `${firstPence}p`;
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
    milesAtFirst += amap.bandMilesFirst;
    milesAt25 += amap.bandMilesAfter;
  }
  return {
    lines,
    businessMiles: ytd,
    journeys: lines.length,
    pence,
    firstPence,
    milesAtFirst: Math.round(milesAtFirst * 10) / 10,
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

// ------------------------------------------------------------- destinations -------

export type MileageTrip = {
  start: string;
  distanceMeters: number;
  business: boolean;
  fromName?: string | null;
  fromKey?: string | null;
  toName?: string | null;
  toKey?: string | null;
};

export type MileageDestination = {
  key: string;
  name: string;
  /** Start times of every car journey to or from this place. */
  starts: string[];
  miles: number;
  /** How many of them are already business. */
  business: number;
};

/**
 * Places you drove to or from, most visited first, so a year of client visits can be
 * marked a place at a time. Home is not a destination: a journey from home counts for
 * where it went, a journey back home for where it came from.
 */
export function mileageDestinations(
  trips: MileageTrip[],
  opts: { homeKey?: string | null; limit?: number } = {},
): MileageDestination[] {
  const byKey = new Map<string, MileageDestination>();
  for (const t of trips) {
    const backHome = Boolean(opts.homeKey) && t.toKey === opts.homeKey;
    const key = backHome ? t.fromKey : t.toKey;
    const name = backHome ? t.fromName : t.toName;
    if (!key || key === opts.homeKey) continue;
    let d = byKey.get(key);
    if (!d) {
      d = { key, name: name || 'Unnamed place', starts: [], miles: 0, business: 0 };
      byKey.set(key, d);
    }
    if (d.name === 'Unnamed place' && name) d.name = name;
    d.starts.push(t.start);
    d.miles += claimMiles(t.distanceMeters);
    if (t.business) d.business += 1;
  }
  return [...byKey.values()]
    .map((d) => ({ ...d, miles: Math.round(d.miles * 10) / 10 }))
    .sort((a, b) => b.starts.length - a.starts.length || b.miles - a.miles || a.name.localeCompare(b.name))
    .slice(0, opts.limit ?? 12);
}

// ------------------------------------------------------------------ claim ---------

export type MileageClaimMeta = {
  taxYearLabel: string;
  vehicle: MileageVehicle;
  /** Shown as given; optional. */
  name?: string | null;
  registration?: string | null;
  /** "10 Dec 2026". */
  generatedOn: string;
  /** Formats a journey's start as a local time, "08:15". */
  timeOf?: (start: string) => string;
};

function html(text: string | number): string {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * A printable claim (save it as PDF from the print dialog): who, which vehicle,
 * the HMRC bands, every business journey with its purpose, and the totals.
 */
export function mileageClaimHtml(report: MileageReport, meta: MileageClaimMeta): string {
  const vehicleText = meta.vehicle === 'motorcycle' ? 'Motorcycle (24p a mile)' : `Car or van (${report.firstPence}p a mile, 25p after 10,000)`;
  const bands =
    meta.vehicle === 'motorcycle'
      ? `<tr><td>Miles at 24p</td><td class="n">${report.businessMiles.toFixed(1)}</td></tr>`
      : `<tr><td>Miles at ${report.firstPence}p</td><td class="n">${report.milesAtFirst.toFixed(1)}</td></tr>` +
        `<tr><td>Miles at 25p</td><td class="n">${report.milesAt25.toFixed(1)}</td></tr>`;
  const missing = report.lines.filter((l) => !l.purpose.trim()).length;
  const rows = report.lines
    .map(
      (l) =>
        `<tr><td>${html(l.date)}</td><td>${html(meta.timeOf ? meta.timeOf(l.start) : '')}</td><td>${html(l.fromName)}</td>` +
        `<td>${html(l.toName)}</td><td>${html(l.purpose)}</td><td class="n">${l.miles.toFixed(1)}</td>` +
        `<td>${html(l.rate)}</td><td class="n">${(l.pence / 100).toFixed(2)}</td></tr>`,
    )
    .join('');
  const who = [
    meta.name ? `<div><b>Name:</b> ${html(meta.name)}</div>` : '',
    `<div><b>Vehicle:</b> ${html(vehicleText)}${meta.registration ? `, ${html(meta.registration.toUpperCase())}` : ''}</div>`,
    `<div><b>Tax year:</b> ${html(meta.taxYearLabel)} (6 April to 5 April)</div>`,
    `<div><b>Made on:</b> ${html(meta.generatedOn)}</div>`,
  ].join('');
  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8">
<title>Business mileage ${html(meta.taxYearLabel)}</title>
<style>
body{font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;margin:24px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:20px 0 6px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;margin:8px 0 12px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;color:#555}.n{text-align:right;font-variant-numeric:tabular-nums}
.sum{width:auto;min-width:320px}.sum td:first-child{padding-right:32px}.total td{font-weight:700;border-top:2px solid #111}
.note{color:#555;font-size:11px;margin-top:16px}.warn{color:#8a4b00}
@media print{body{margin:0}thead{display:table-header-group}tr{break-inside:avoid}}
</style></head><body>
<h1>Business mileage log</h1>
<div class="meta">${who}</div>
<h2>Summary</h2>
<table class="sum"><tbody>
<tr><td>Business journeys</td><td class="n">${report.journeys}</td></tr>
${bands}
<tr class="total"><td>Business miles</td><td class="n">${report.businessMiles.toFixed(1)}</td></tr>
<tr class="total"><td>Approved mileage allowance</td><td class="n">${html(poundsText(report.pence))}</td></tr>
</tbody></table>
${missing ? `<p class="warn">${missing} journey${missing === 1 ? ' has' : 's have'} no purpose yet. HMRC expects the reason for each business journey.</p>` : ''}
<h2>Journeys</h2>
<table><thead><tr><th>Date</th><th>Time</th><th>From</th><th>To</th><th>Purpose</th><th class="n">Miles</th><th>Rate</th><th class="n">£</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">No business journeys marked.</td></tr>'}</tbody></table>
<p class="note">Journeys and distances were rebuilt from location history recorded on the phone, so a distance may differ from the road
distance and a journey the phone missed will not be listed. Check this log against your own records (diary, invoices, fuel receipts)
before you claim. It is a record to support your claim, not tax advice. HMRC does not count ordinary commuting between home and a
permanent workplace as business travel.</p>
</body></html>`;
}
