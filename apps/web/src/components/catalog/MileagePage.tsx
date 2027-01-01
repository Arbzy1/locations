import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Briefcase, Download, MapPin, Printer } from 'lucide-react';
import { toast } from 'sonner';
import {
  MILEAGE_PURPOSE_MAX,
  mileageClaimHtml,
  mileageCsv,
  mileageDestinations,
  mileageReport,
  poundsText,
  ukTaxYearLabel,
  ukTaxYearOf,
  type MileageDestination,
  type MileageVehicle,
} from '@locations/brim/shared';
import { useHomeWork, useMileage, type MileageJourney, type MileageList } from '../../hooks/useApi';
import { useSession } from '../../lib/auth';
import { downloadTextFile } from '../../lib/explorer/insights-export';
import { postEdit } from '../../lib/explorer/visit-edit';
import { useUnits } from '../../lib/units';
import { formatDayMonth, formatNumber, formatShortDate, formatTime, UK_LOCALE } from '../../utils/format';
import CatalogPage from './CatalogPage';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/states';

const PAGE = 150;
const selectClass = 'h-11 rounded-lg border border-border bg-bg px-3 text-sm text-text';

/** UK business mileage from your real car journeys, for an HMRC claim. */
export default function MileagePage() {
  const thisYear = ukTaxYearOf(new Date().toISOString().slice(0, 10));
  // Null until picked: the API opens on the latest tax year with car journeys.
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [vehicle, setVehicle] = useState<MileageVehicle>('car');
  const [onlyBusiness, setOnlyBusiness] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [registration, setRegistration] = useState('');
  const { isPro } = useUnits();
  const { data, isLoading, isError, error } = useMileage(isPro ? pickedYear : null, isPro);
  const taxYear = pickedYear ?? data?.taxYear ?? thisYear;
  const { data: hw } = useHomeWork();
  const { data: session } = useSession();
  const editable = Boolean(session?.user) && (session?.user as { role?: string } | undefined)?.role !== 'demo';
  const { timezone } = useUnits();
  const queryClient = useQueryClient();

  const journeys = useMemo(() => data?.journeys ?? [], [data]);
  const report = useMemo(
    () =>
      mileageReport(
        journeys.map((j) => ({
          start: j.start,
          date: j.date,
          distanceMeters: j.distanceMeters,
          business: j.business,
          purpose: j.purpose,
          fromName: j.fromName,
          toName: j.toName,
        })),
        vehicle,
        taxYear,
      ),
    [journeys, vehicle, taxYear],
  );
  const lineByStart = useMemo(() => new Map(report.lines.map((l) => [l.start, l])), [report]);
  const visible = onlyBusiness ? journeys.filter((j) => j.business) : journeys;

  const destinations = useMemo(
    () => mileageDestinations(journeys, { homeKey: hw?.home?.cluster ?? null, limit: 12 }),
    [journeys, hw?.home?.cluster],
  );

  const work = hw?.work ?? null;
  const toOrFromWork = work
    ? journeys.filter((j) => !j.business && (j.toKey === work.cluster || j.fromKey === work.cluster))
    : [];

  async function mark(starts: string[], business: boolean, purpose?: string | null) {
    const before = queryClient.getQueriesData<MileageList>({ queryKey: ['mileage'] });
    const set = new Set(starts);
    queryClient.setQueriesData<MileageList>({ queryKey: ['mileage'] }, (old) =>
      old
        ? {
            ...old,
            journeys: old.journeys.map((j) =>
              set.has(j.start) ? { ...j, business, ...(purpose !== undefined ? { purpose } : {}) } : j,
            ),
          }
        : old,
    );
    try {
      for (let i = 0; i < starts.length; i += 500) {
        await postEdit('/api/mileage/mark', {
          starts: starts.slice(i, i + 500),
          business,
          ...(purpose !== undefined ? { purpose } : {}),
        });
      }
    } catch (err) {
      for (const [k, v] of before) queryClient.setQueryData(k, v);
      toast.error(err instanceof Error ? err.message : 'Could not save');
    }
  }

  function exportCsv() {
    downloadTextFile(`business-mileage-${ukTaxYearLabel(taxYear).replace('/', '-')}.csv`, mileageCsv(report), 'text/csv');
  }

  function printClaim() {
    const doc = mileageClaimHtml(report, {
      taxYearLabel: ukTaxYearLabel(taxYear),
      vehicle,
      name: session?.user?.name || null,
      registration: registration.trim() || null,
      generatedOn: formatShortDate(new Date(), UK_LOCALE),
      timeOf: (start) => formatTime(start, timezone, UK_LOCALE),
    });
    // A hidden frame prints without a pop-up; "Save as PDF" in the dialog makes the file.
    const frame = document.createElement('iframe');
    frame.title = 'Business mileage claim';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = doc;
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 60_000);
    };
    document.body.appendChild(frame);
  }

  const newest = Math.max(thisYear, data?.latestTaxYear ?? thisYear);
  const years = Array.from({ length: 10 }, (_, i) => newest - i);

  return (
    <CatalogPage
      title="Business mileage"
      description="Your car journeys in a UK tax year. Mark the business ones to see the HMRC approved mileage allowance and download a claim."
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-text-muted">
          <span className="mb-1 block">Tax year</span>
          <select
            className={selectClass}
            title="UK tax year, 6 April to 5 April"
            value={taxYear}
            onChange={(e) => {
              setPickedYear(Number(e.target.value));
              setShown(PAGE);
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {ukTaxYearLabel(y)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-text-muted">
          <span className="mb-1 block">Vehicle</span>
          <select
            className={selectClass}
            title={`Cars and vans get ${report.firstPence}p a mile, then 25p after 10,000 miles; motorcycles 24p`}
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value as MileageVehicle)}
          >
            <option value="car">Car or van</option>
            <option value="motorcycle">Motorcycle</option>
          </select>
        </label>
        <label className="text-sm text-text-muted">
          <span className="mb-1 block">Registration (optional)</span>
          <input
            className={`${selectClass} w-36 uppercase`}
            value={registration}
            maxLength={12}
            placeholder="AB12 CDE"
            title="Printed on the claim; not saved"
            onChange={(e) => setRegistration(e.target.value)}
          />
        </label>
        <Button
          type="button"
          variant="outline"
          className="ml-auto"
          title="Print the claim, or choose Save as PDF in the print dialog"
          disabled={report.journeys === 0}
          onClick={printClaim}
        >
          <Printer size={16} /> Print or PDF
        </Button>
        <Button
          type="button"
          variant="outline"
          title="Download the business journeys as a spreadsheet (CSV)"
          disabled={report.journeys === 0}
          onClick={exportCsv}
        >
          <Download size={16} /> Export CSV
        </Button>
      </div>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-bg p-4 sm:grid-cols-4">
        <div>
          <div className="text-xs text-text-muted">Business miles</div>
          <div className="text-2xl font-semibold text-text">{formatNumber(report.businessMiles, undefined, UK_LOCALE)}</div>
        </div>
        <div>
          <div className="text-xs text-text-muted">HMRC allowance</div>
          <div className="text-2xl font-semibold text-text">{poundsText(report.pence)}</div>
        </div>
        <div>
          <div className="text-xs text-text-muted">Business journeys</div>
          <div className="text-2xl font-semibold text-text">{report.journeys}</div>
        </div>
        <div>
          <div className="text-xs text-text-muted">Car journeys</div>
          <div className="text-2xl font-semibold text-text">{journeys.length}</div>
        </div>
        <p className="col-span-2 text-xs text-text-muted sm:col-span-4">
          {vehicle === 'motorcycle'
            ? 'Motorcycles: 24p a mile all year.'
            : report.milesLeftAtHigherRate > 0
              ? `${report.firstPence}p a mile for the first 10,000 business miles, then 25p. ${formatNumber(report.milesLeftAtHigherRate, undefined, UK_LOCALE)} miles left at ${report.firstPence}p this tax year.`
              : `Over 10,000 business miles: ${formatNumber(report.milesAt25, undefined, UK_LOCALE)} miles at 25p.`}{' '}
          Miles come from your Timeline and may differ from the road distance.
        </p>
      </section>

      {editable && (toOrFromWork.length > 0 || journeys.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {toOrFromWork.length > 0 && (
            <Button
              type="button"
              variant="outline"
              title={`Mark the ${toOrFromWork.length} journeys to or from ${work?.label || 'your work place'} as business`}
              onClick={() => void mark(toOrFromWork.map((j) => j.start), true)}
            >
              <Briefcase size={16} /> Mark {toOrFromWork.length} to or from {work?.label || 'Work'}
            </Button>
          )}
          <label className="ml-auto inline-flex min-h-11 items-center gap-2 text-sm text-text-muted">
            <input
              title="Show only journeys marked as business"
              type="checkbox"
              checked={onlyBusiness}
              onChange={(e) => setOnlyBusiness(e.target.checked)}
              className="h-4 w-4"
            />
            Business only
          </label>
        </div>
      )}
      {toOrFromWork.length > 0 && (
        <p className="-mt-2 text-xs text-text-muted">
          HMRC does not count ordinary commuting between home and a permanent workplace as business travel.
        </p>
      )}

      {isPro && editable && destinations.length > 0 && (
        <Destinations destinations={destinations} onMark={mark} />
      )}

      {!isPro ? (
        <EmptyState
          title="The business mileage log is part of Locations Pro."
          body="Upgrade in Settings → Billing to list your car journeys for each UK tax year, mark business trips and download the log."
        />
      ) : isLoading ? (
        <p className="text-sm text-text-muted">Loading your car journeys…</p>
      ) : isError ? (
        <EmptyState title="Could not load your journeys." body={error instanceof Error && /Pro/.test(error.message) ? error.message : "Try again in a moment."} />
      ) : journeys.length === 0 ? (
        <EmptyState
          title={`No car journeys in ${ukTaxYearLabel(taxYear)}.`}
          body="Journeys your Timeline recorded as driving appear here. Fix a journey's mode from its pencil button on the day."
        />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border" aria-label="Car journeys">
          {visible.slice(0, shown).map((j) => (
            <JourneyRow
              key={j.start}
              journey={j}
              timezone={timezone}
              editable={editable}
              line={lineByStart.get(j.start)}
              onMark={mark}
            />
          ))}
        </ul>
      )}
      {visible.length > shown && (
        <Button title="Show more journeys" type="button" variant="ghost" className="w-full" onClick={() => setShown((n) => n + PAGE)}>
          Show more ({visible.length - shown} left)
        </Button>
      )}
      {data?.truncated && (
        <p className="text-xs text-text-muted">Only the first {journeys.length} car journeys of this tax year are listed.</p>
      )}
    </CatalogPage>
  );
}

function JourneyRow({
  journey: j,
  timezone,
  editable,
  line,
  onMark,
}: {
  journey: MileageJourney;
  timezone: string | null | undefined;
  editable: boolean;
  line: { miles: number; rate: string; pence: number } | undefined;
  onMark: (starts: string[], business: boolean, purpose?: string | null) => Promise<void>;
}) {
  const [purpose, setPurpose] = useState(j.purpose ?? '');
  const miles = Math.round((j.distanceMeters / 1609.344) * 10) / 10;
  const route = `${j.fromName || 'Unknown place'} → ${j.toName || 'Unknown place'}`;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
      <button
        type="button"
        aria-pressed={j.business}
        disabled={!editable}
        title={j.business ? 'Business journey. Tap to remove it from the claim.' : 'Tap to count this journey as business'}
        onClick={() => void onMark([j.start], !j.business)}
        className={`inline-flex h-11 shrink-0 items-center gap-1 rounded-lg border px-3 text-xs font-medium ${
          j.business ? 'border-accent bg-accent/15 text-text' : 'border-border text-text-muted'
        }`}
      >
        <Briefcase size={14} /> {j.business ? 'Business' : 'Personal'}
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-text" title={route}>
          {route}
        </div>
        <div className="text-xs text-text-muted">
          {formatDayMonth(j.date, UK_LOCALE)} · {formatTime(j.start, timezone, UK_LOCALE)} · {formatNumber(miles, undefined, UK_LOCALE)} mi
          {line ? ` · ${line.rate} · ${poundsText(line.pence)}` : ''}
        </div>
      </div>
      {editable && (
        <input
          type="text"
          value={purpose}
          maxLength={MILEAGE_PURPOSE_MAX}
          placeholder="Purpose"
          title="What the journey was for (HMRC asks for this)"
          aria-label={`Purpose of the journey on ${formatDayMonth(j.date, UK_LOCALE)}`}
          onChange={(e) => setPurpose(e.target.value)}
          onBlur={() => {
            const next = purpose.trim();
            if (next === (j.purpose ?? '')) return;
            // A purpose means the journey is for work.
            void onMark([j.start], next ? true : j.business, next || null);
          }}
          className="h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text sm:w-56"
        />
      )}
    </li>
  );
}

/** Where you drove most, so a year of client or site visits is marked a place at a time. */
function Destinations({
  destinations,
  onMark,
}: {
  destinations: MileageDestination[];
  onMark: (starts: string[], business: boolean, purpose?: string | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Places you drove to" className="rounded-xl border border-border bg-bg">
      <button
        title="Mark every journey to a place as business or personal"
        type="button"
        className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-sm font-medium text-text"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <MapPin size={16} aria-hidden /> Mark by place
        <span className="font-normal text-text-muted">
          · {destinations.length} places you drove to most this tax year
        </span>
        <span className="ml-auto text-text-muted" aria-hidden>
          {open ? '−' : '+'}
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-border border-t border-border">
          {destinations.map((d) => (
            <DestinationRow key={d.key} destination={d} onMark={onMark} />
          ))}
        </ul>
      )}
    </section>
  );
}

function DestinationRow({
  destination: d,
  onMark,
}: {
  destination: MileageDestination;
  onMark: (starts: string[], business: boolean, purpose?: string | null) => Promise<void>;
}) {
  const [purpose, setPurpose] = useState('');
  const all = d.business === d.starts.length;
  return (
    <li className="flex flex-wrap items-center gap-2 px-4 py-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-text">{d.name}</div>
        <div className="text-xs text-text-muted">
          {d.starts.length} journey{d.starts.length === 1 ? '' : 's'} · {formatNumber(d.miles, undefined, UK_LOCALE)} miles
          {d.business > 0 ? ` · ${d.business} business` : ''}
        </div>
      </div>
      {!all && (
        <input
          title="Why you drove there, printed on the claim"
          className="h-11 w-44 rounded-lg border border-border bg-bg px-3 text-sm text-text"
          value={purpose}
          maxLength={MILEAGE_PURPOSE_MAX}
          placeholder="Purpose (optional)"
          aria-label={`Purpose for journeys to ${d.name}`}
          onChange={(e) => setPurpose(e.target.value)}
        />
      )}
      <Button
        type="button"
        variant="outline"
        title={all ? `Mark the journeys to ${d.name} as personal` : `Mark all ${d.starts.length} journeys to or from ${d.name} as business`}
        onClick={() => {
          const next = purpose.trim();
          void onMark(d.starts, !all, all ? undefined : next || undefined);
          setPurpose('');
        }}
      >
        {all ? 'Unmark' : 'Mark business'}
      </Button>
    </li>
  );
}
