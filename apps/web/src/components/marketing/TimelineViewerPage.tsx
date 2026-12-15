import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, Lock } from 'lucide-react';
import { runInWorker } from '../../lib/import/browser-import';
import { timelinePreview, type TimelinePreview } from '../../lib/marketing/timeline-preview';
import { MODE_LABELS } from '../../types';
import { Button } from '../ui/button';
import MarketingLayout from './MarketingLayout';

const PreviewMap = lazy(() => import('./PreviewMap'));

function dateText(date: string | null): string {
  if (!date) return '';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Free, no account: drop a Timeline export and see it, read entirely in this browser. */
export default function TimelineViewerPage() {
  const [preview, setPreview] = useState<TimelinePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'View your Google Timeline on a computer · Locations';
  }, []);

  async function open(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await runInWorker({ type: 'parse', file });
      if (res.type !== 'parsed') throw new Error('This file could not be read.');
      if (!res.visits.length && !res.activities.length) throw new Error('No places or journeys were found in this file.');
      setPreview(timelinePreview(res.visits, res.activities));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This file could not be read.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <MarketingLayout title="View your Google Timeline">
      <div className="max-w-3xl space-y-4">
        <p className="text-base text-text">
          See your Google Maps Timeline on a computer: where you went, how far you travelled and the places you spent most time.
          Free, with no account.
        </p>
        <p className="flex items-start gap-2">
          <Lock size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          Your file is read inside this browser tab. It is not uploaded, and closing the tab forgets it.
        </p>

        <div
          className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center ${dragging ? 'border-accent bg-accent/5' : 'border-border'}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void open(e.dataTransfer.files[0]);
          }}
        >
          <FileUp size={28} className="text-accent" aria-hidden />
          <p className="text-text">Drop your Timeline file here</p>
          <p className="text-xs">
            Timeline.json from your phone, location-history.json, Records.json, or the Takeout .zip.
          </p>
          <input
            title="Choose a Timeline JSON or Takeout zip. It stays on this device"
            ref={input}
            type="file"
            accept=".json,.zip,application/json,application/zip"
            className="sr-only"
            id="timeline-file"
            onChange={(e) => void open(e.target.files?.[0])}
          />
          <Button title="Choose a Timeline JSON or Takeout zip. It stays on this device" asChild disabled={busy}>
            <label htmlFor="timeline-file" className="cursor-pointer">
              {busy ? 'Reading your file…' : 'Choose a file'}
            </label>
          </Button>
          <p className="text-xs">
            No file yet? <Link to="/timeline-guide" className="underline">How to export your Timeline</Link> from Android or iPhone.
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-border bg-surface p-3 text-text">
            {error}
          </p>
        )}

        {preview && <Preview preview={preview} />}
      </div>
    </MarketingLayout>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs">{label}</div>
      <div className="text-2xl font-semibold text-text">{value}</div>
    </div>
  );
}

function Preview({ preview: p }: { preview: TimelinePreview }) {
  const most = Math.max(...p.years.map((y) => y.days), 1);
  return (
    <section aria-label="Your Timeline" className="space-y-6">
      <h2 className="font-display text-xl font-semibold text-text">
        {dateText(p.first)} to {dateText(p.last)}
      </h2>
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-4">
        <Stat label="Days with history" value={p.days.toLocaleString('en-GB')} />
        <Stat label="Place visits" value={p.visits.toLocaleString('en-GB')} />
        <Stat label="Journeys" value={p.journeys.toLocaleString('en-GB')} />
        <Stat label="Miles travelled" value={p.miles.toLocaleString('en-GB')} />
      </div>

      <Suspense fallback={<div className="h-[420px] rounded-xl border border-border" />}>
        <PreviewMap spots={p.spots} />
      </Suspense>

      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 font-semibold text-text">Places you spent most time</h3>
          <ol className="space-y-1">
            {p.places.map((pl, i) => (
              <li key={pl.key} className="flex gap-2">
                <span className="w-5 text-right">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate text-text">{pl.name || 'A place without a name in the file'}</span>
                <span>{pl.visits.toLocaleString('en-GB')} visits</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3 className="mb-2 font-semibold text-text">How you travelled</h3>
          <ul className="space-y-1">
            {p.modes.slice(0, 7).map((m) => (
              <li key={m.mode} className="flex gap-2">
                <span className="min-w-0 flex-1 text-text">{MODE_LABELS[m.mode] ?? m.mode}</span>
                <span>{m.miles.toLocaleString('en-GB')} mi · {m.journeys.toLocaleString('en-GB')} journeys</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {p.years.length > 1 && (
        <div>
          <h3 className="mb-2 font-semibold text-text">Days with history each year</h3>
          <ul className="space-y-1">
            {p.years.map((y) => (
              <li key={y.year} className="flex items-center gap-2">
                <span className="w-10">{y.year}</span>
                <span className="h-3 rounded bg-accent" style={{ width: `${Math.max(2, (y.days / most) * 70)}%` }} aria-hidden />
                <span>{y.days}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <h3 className="font-display text-lg font-semibold text-text">Keep it, and see every day</h3>
        <p>
          With a free account you keep this history safe from Google&apos;s deletions and see each day as a map journal: every stop and
          journey, fixed when Google got it wrong, with year reviews, streaks and the places you have been.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button title="Create a free account" asChild>
            <Link to="/signup">Create a free account</Link>
          </Button>
          <Button title="Compare the free and Pro plans" asChild variant="outline">
            <Link to="/pricing">See what Pro adds</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
