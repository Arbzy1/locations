import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { useSearch } from '../../hooks/useApi';
import { Label } from '../ui/label';

export type PickedPlace = { cluster: string; label?: string; lat: number; lon: number };

/** Search your own places by name, label or tag, and pick one. */
export default function PlacePicker({
  id,
  onPick,
  picked,
}: {
  id: string;
  onPick: (place: PickedPlace) => void;
  picked?: PickedPlace | null;
}) {
  const [q, setQ] = useState('');
  // Search after a short pause, so typing does not use up the search rate limit.
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isFetching } = useSearch(term);
  const places = data?.places ?? [];
  return (
    <div>
      <Label htmlFor={id} className="mb-1 block text-sm">
        Place
      </Label>
      <input
        id={id}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search your places"
        title="Search your places by name, label or tag"
        className="h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text"
      />
      {picked && (
        <p className="mt-1 text-xs text-text-muted">
          Chosen: <span className="font-medium text-text">{picked.label || picked.cluster}</span>
        </p>
      )}
      {q.trim().length >= 2 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-border" aria-label="Matching places">
          {places.length === 0 && (
            <li className="px-3 py-2 text-xs text-text-muted">{isFetching ? 'Searching…' : 'No places match.'}</li>
          )}
          {places.map((p) => (
            <li key={p.cluster}>
              <button
                type="button"
                title={`Choose ${p.label || p.cluster}`}
                onClick={() => {
                  onPick(p);
                  setQ('');
                }}
                className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm text-text hover:bg-accent/5"
              >
                <MapPin size={14} className="shrink-0 text-visit" />
                <span className="truncate">{p.label || p.cluster}</span>
                <span className="ml-auto shrink-0 text-xs text-text-muted">last {p.date}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
