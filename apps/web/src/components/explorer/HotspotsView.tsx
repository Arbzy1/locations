import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  useHeatmap,
  useHeatmapLayers,
  useHomeWork,
  useAreas,
  useInvalidateLocationQueries,
  useSources,
  usePlaceLabels,
} from '../../hooks/useApi';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useSession } from '../../lib/auth';
import MapView from './Map';
import MobilePanel, { MobilePanelOpenButton, type MobilePanelHeight } from '../shell/MobilePanel';
import HotspotDays from './HotspotDays';
import { Flame, EyeOff, Eye, Pencil, Star, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../lib/utils';
import { Link, useSearchParams } from 'react-router-dom';
import { placePath } from '../../lib/nav/paths';
import { formatDuration } from '../../utils/format';
import type { HeatmapPoint, HotspotLabel, MapFocusTarget } from '../../types';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import { Button } from '../ui/button';
import FilterPresets from './FilterPresets';
import { AreaDrawCard, AreaMapOverlay } from './AreaDrawCard';
import { computeDrawnAreaStats, type DrawnArea } from '../../lib/explorer/area-draw';
import {
  parseHotspotsQuery,
  serializeHotspotsQuery,
  type HotspotsQuery,
} from '../../lib/nav/view-search-params';
import {
  PLACE_COLOR_TOKENS,
  filterAndRankPlaces,
  findPlaceLabel,
  isPlaceColorToken,
  hotspotSubtitle,
  mergeByPlace,
  placeMetric,
  sourceTokenVar,
  toggleChip,
  uniqueLabelTags,
  uniqueTopTypes,
  type PlaceLabelMeta,
} from '../../lib/explorer/hotspots';

type HotspotArea = HeatmapPoint & {
  label: string;
  cluster: string;
  totalDurationMinutes: number;
  uniqueDays: number;
  topTypes: string[];
  settlement: string | null;
};

const COLOR_BG: Record<(typeof PLACE_COLOR_TOKENS)[number], string> = {
  accent: 'bg-accent',
  visit: 'bg-visit',
  walk: 'bg-walk',
  train: 'bg-train',
  car: 'bg-car',
  bus: 'bg-bus',
  cycle: 'bg-cycle',
};

function toArea(p: HeatmapPoint): HotspotArea {
  return {
    ...p,
    label: p.label || `Near ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`,
    cluster: p.cluster || p.label || `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`,
    totalDurationMinutes: p.totalDurationMinutes ?? 0,
    uniqueDays: p.uniqueDays ?? 0,
    topTypes: p.topTypes ?? [],
    settlement: p.settlement ?? null,
  };
}

async function patchPlace(body: Record<string, unknown>) {
  const res = await fetch('/api/places/labels', {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.ok;
}

/** Other rows with the same name within about 500 m: almost always one place Google split in two. */
function nearbyTwins(area: HotspotArea, all: readonly HotspotArea[]): HotspotArea[] {
  if (!area.placeKey) return [];
  const kmPerDegLat = 111;
  const kmPerDegLon = 111 * Math.cos((area.lat * Math.PI) / 180);
  return all.filter((o) => {
    if (o === area || !o.placeKey || o.placeKey === area.placeKey) return false;
    if (o.label.trim().toLowerCase() !== area.label.trim().toLowerCase()) return false;
    const dx = (o.lon - area.lon) * kmPerDegLon;
    const dy = (o.lat - area.lat) * kmPerDegLat;
    return Math.hypot(dx, dy) <= 0.5;
  });
}

function AreaDetails({
  area,
  meta,
  canEdit,
  twins = [],
  onPatched,
}: {
  area: HotspotArea;
  meta: PlaceLabelMeta | undefined;
  canEdit: boolean;
  twins?: HotspotArea[];
  onPatched: () => void;
}) {
  const [label, setLabel] = useState(area.label);
  const [tagDraft, setTagDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  // The hotspot's own place, not its 0.5 degree grid square (which covers a whole town).
  const placeKey = area.placeKey || `${area.lat.toFixed(5)},${area.lon.toFixed(5)}`;
  const favourite = Boolean(meta?.favourite);
  const tags = meta?.tags ?? [];
  const color = meta?.color ?? null;

  const run = async (body: Record<string, unknown>) => {
    setSaving(true);
    await patchPlace({ placeKey, ...body });
    setSaving(false);
    onPatched();
  };

  const mergeTwins = async () => {
    const group = [area, ...twins].sort((a, b) => b.count - a.count);
    const keys = group.map((g) => g.placeKey).filter((k): k is string => Boolean(k));
    if (keys.length < 2) return;
    setSaving(true);
    const res = await fetch('/api/places/merge', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys, into: keys[0], label: area.label }),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error('Could not count these as one place.');
      return;
    }
    toast.success(`Counted as one place: ${area.label}.`);
    onPatched();
  };

  const addTag = () => {
    const next = tagDraft.trim();
    if (!next) return;
    setTagDraft('');
    void run({ tags: [...tags, next].slice(0, 5) });
  };

  return (
    <div className="rounded-lg border border-border bg-bg/50 p-3">

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
        <dt className="text-text-muted">Visits</dt>
        <dd className="text-right font-mono">{area.count}</dd>
        <dt className="text-text-muted">Days</dt>
        <dd className="text-right font-mono">{area.uniqueDays}</dd>
        <dt className="text-text-muted">Time there</dt>
        <dd className="text-right font-mono">{formatDuration(area.totalDurationMinutes)}</dd>
        {area.street && area.street !== area.label && (
          <>
            <dt className="text-text-muted">Street</dt>
            <dd className="text-right">{area.street}</dd>
          </>
        )}
        {area.settlement && (
          <>
            <dt className="text-text-muted">Area</dt>
            <dd className="text-right">{area.settlement}</dd>
          </>
        )}
      </dl>
      {readableTypes(area.topTypes).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {readableTypes(area.topTypes).map((t) => (
            <span key={t} className="rounded border border-border bg-bg px-1.5 py-0.5 text-xs text-text-muted">
              {t}
            </span>
          ))}
        </div>
      )}
      {canEdit && twins.length > 0 && (
        <div className="mt-3 rounded-lg border border-accent/40 bg-accent/10 p-2 text-sm">
          <p className="text-text">
            {twins.length === 1 ? 'Another place' : `${twins.length} other places`} called “{area.label}” {twins.length === 1 ? 'is' : 'are'} right next to this one.
          </p>
          <Button title="Merge these places, which share a name" type="button" size="sm" className="mt-2" disabled={saving} onClick={() => void mergeTwins()}>
            Count as one place
          </Button>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild title="Open the full page for this place">
          <Link to={placePath(area.placeKey || area.cluster)}>Place page</Link>
        </Button>
        {canEdit && (
          <Button
            type="button"
            variant={editing ? 'default' : 'outline'}
            size="sm"
            aria-expanded={editing}
            title="Rename, colour, tag or hide this place"
            onClick={() => setEditing((v) => !v)}
          >
            <Pencil size={14} />
            {editing ? 'Done editing' : 'Edit place'}
          </Button>
        )}
      </div>
      {canEdit && editing && (
        <>
          <div className="mt-3 flex gap-2">
            <EjectField label="Place name" htmlFor={`place-name-${placeKey}`} className="min-w-0 flex-1">
              <Input
                id={`place-name-${placeKey}`}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                title="Custom name for this place"
              />
            </EjectField>
            <Button
              type="button"
              size="sm"
              title="Save place name"
              disabled={saving}
              onClick={() => void run({ label: label.trim() })}
            >
              Save
            </Button>
          </div>
          <Button
            type="button"
            variant={favourite ? 'default' : 'outline'}
            size="sm"
            className="mt-2"
            title={favourite ? 'Remove from favourites' : 'Mark as favourite'}
            aria-label={favourite ? 'Remove from favourites' : 'Mark as favourite'}
            disabled={saving}
            onClick={() => void run({ favourite: !favourite })}
          >
            <Star size={14} className={favourite ? 'fill-current' : ''} />
            {favourite ? 'Favourited' : 'Favourite'}
          </Button>
          <div className="mt-3">
            <p className="mb-1 text-xs font-medium text-text-muted">Colour</p>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant={color ? 'outline' : 'default'}
                size="sm"
                className="h-11 px-2"
                title="Clear place colour"
                disabled={saving}
                onClick={() => void run({ color: null })}
              >
                None
              </Button>
              {PLACE_COLOR_TOKENS.map((token) => (
                <Button
                  key={token}
                  type="button"
                  variant="outline"
                  size="icon"
                  title={`Set colour ${token}`}
                  aria-label={`Set colour ${token}`}
                  disabled={saving}
                  className={color === token ? 'ring-2 ring-accent' : ''}
                  onClick={() => void run({ color: token })}
                >
                  <span className={`h-5 w-5 rounded ${COLOR_BG[token]}`} />
                </Button>
              ))}
            </div>
          </div>
          <div className="mt-3">
            <p className="mb-1 text-xs font-medium text-text-muted">Tags</p>
            <div className="mb-2 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <Button
                  key={tag}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11"
                  title={`Remove tag ${tag}`}
                  disabled={saving}
                  onClick={() => void run({ tags: tags.filter((t) => t !== tag) })}
                >
                  {tag} ×
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <EjectField label="Add tag" htmlFor={`place-tag-${placeKey}`} className="min-w-0 flex-1">
                <Input
                  id={`place-tag-${placeKey}`}
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  title="Add a short tag for this place"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                />
              </EjectField>
              <Button type="button" size="sm" title="Add tag" disabled={saving} onClick={addTag}>
                Add
              </Button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Hide this place from Hotspots, search, and Insights"
              disabled={saving}
              onClick={() => void run({ hidden: true, label: label.trim() || area.label })}
            >
              <EyeOff size={14} />
              Hide this place
            </Button>
          </div>
        </>
      )}
      {canEdit && editing && (
        <p className="mt-2 text-xs text-text-muted">To delete everything at this place, open its place page.</p>
      )}
    </div>
  );
}

const EMPTY_LABELS: PlaceLabelMeta[] = [];

/** Google labels that say how it knows a place ("Aliased Location") are not types worth showing. */
const HIDDEN_TYPES = new Set(['unknown', 'aliased location', 'searched address']);
/** Filter chips: Google's raw types folded into plain names ("Inferred Home" and "Home" are one chip). */
function typeGroups(types: readonly string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const raw of types) {
    if (HIDDEN_TYPES.has(raw.trim().toLowerCase())) continue;
    const label = raw.replace(/^inferred\s+/i, '');
    groups.set(label, [...(groups.get(label) ?? []), raw]);
  }
  return [...groups.entries()];
}

function readableTypes(types: readonly string[]): string[] {
  const out = types
    .filter((t) => !HIDDEN_TYPES.has(t.trim().toLowerCase()))
    .map((t) => t.replace(/^inferred\s+/i, ''));
  return [...new Set(out)];
}

const BAND_TITLES = {
  morning: 'Show places you were at between 5am and noon',
  daytime: 'Show places you were at between noon and 5pm',
  evening: 'Show places you were at between 5pm and 10pm',
  night: 'Show places you were at between 10pm and 5am',
} as const;

export default function HotspotsView() {
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  const { data: sources } = useSources();
  const { data: homeWork } = useHomeWork();
  const { data: areas } = useAreas();
  const { data: labels } = usePlaceLabels();
  const invalidate = useInvalidateLocationQueries();
  const [params, setParams] = useSearchParams();
  const filters = parseHotspotsQuery(params);
  const from = filters.from;
  const to = filters.to;
  const band = filters.band;
  const season = filters.season;
  const sourceIds = filters.sources;
  const selectedTypes = filters.types;
  const selectedTags = filters.tags;
  const favouritesOnly = filters.fav;
  const rankBy = filters.rank;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount =
    (from ? 1 : 0) +
    (to ? 1 : 0) +
    (band ? 1 : 0) +
    (season ? 1 : 0) +
    (favouritesOnly ? 1 : 0) +
    selectedTypes.length +
    selectedTags.length +
    (sourceIds.length ? 1 : 0);
  const spotRaw = params.get('spot');
  const spot = useMemo(() => {
    const [lat, lon] = (spotRaw ?? '').split(',').map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) && spotRaw ? { lat, lon } : null;
  }, [spotRaw]);
  const patchFilters = (next: Partial<HotspotsQuery>) => {
    const out = serializeHotspotsQuery({ ...filters, ...next });
    if (spotRaw) out.set('spot', spotRaw);
    setParams(out, { replace: true });
  };
  /** Selected hotspot lives in the URL so reloads and back navigation keep it. */
  const setSpot = (point: { lat: number; lon: number } | null) => {
    const out = new URLSearchParams(params);
    if (point) out.set('spot', `${point.lat.toFixed(5)},${point.lon.toFixed(5)}`);
    else out.delete('spot');
    setParams(out);
    if (point) setPanelOpen(true);
  };
  const { data: heatmapPoints, isLoading, isError, refetch } = useHeatmap({
    from: from || undefined,
    to: to || undefined,
    band: band || undefined,
    season: season || undefined,
    sources: sourceIds.length ? sourceIds : undefined,
    withDates: true,
  });
  const activeSourceIds =
    sourceIds.length ? sourceIds : (sources ?? []).map((s) => s.id);
  const layerQueries = useHeatmapLayers(
    activeSourceIds.length > 1 ? activeSourceIds : undefined,
    { from: from || undefined, to: to || undefined, band: band || undefined, season: season || undefined },
  );
  const { isDesktop, isPhone } = useBreakpoint();
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheetHeight, setSheetHeight] = useState<MobilePanelHeight>('half');
  const [sizeSignal, setSizeSignal] = useState(0);
  const [areaSelection, setAreaSelection] = useState<DrawnArea | null>(null);
  const [areaMode, setAreaMode] = useState<'circle' | 'polygon' | null>(null);

  useEffect(() => {
    if (filters.lat == null || filters.lon == null) return;
    setFocusTarget({ lat: filters.lat, lon: filters.lon, zoom: 16 });
  }, [filters.lat, filters.lon]);

  const bumpSize = useCallback(() => setSizeSignal((n) => n + 1), []);
  const labelRows: PlaceLabelMeta[] = labels ?? EMPTY_LABELS;

  const allAreas = useMemo(
    () => (heatmapPoints ?? []).map((p) => toArea(p)),
    [heatmapPoints],
  );

  const spotLabel = useMemo(() => {
    if (!spot) return '';
    const near = allAreas.find((a) => Math.abs(a.lat - spot.lat) < 2e-4 && Math.abs(a.lon - spot.lon) < 2e-4);
    return near ? (near.settlement && !near.label.includes(near.settlement) ? `${near.label} (${near.settlement})` : near.label) : `Near ${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}`;
  }, [spot, allAreas]);

  // The ranked list shows each real place once; the heatmap below still uses every cell.
  const placeAreas = useMemo(() => mergeByPlace(allAreas), [allAreas]);

  const typeOptions = useMemo(() => uniqueTopTypes(allAreas), [allAreas]);
  const tagOptions = useMemo(() => uniqueLabelTags(labelRows), [labelRows]);
  const hiddenLabels = useMemo(() => labelRows.filter((l) => l.hidden), [labelRows]);

  const filteredAreas = useMemo(
    () =>
      filterAndRankPlaces(allAreas, {
        types: selectedTypes,
        tags: selectedTags,
        favouritesOnly,
        rankBy,
        labels: labelRows,
      }),
    [allAreas, selectedTypes, selectedTags, favouritesOnly, rankBy, labelRows],
  );

  const listAreas = useMemo(
    () =>
      filterAndRankPlaces(placeAreas, {
        types: selectedTypes,
        tags: selectedTags,
        favouritesOnly,
        rankBy,
        labels: labelRows,
      }),
    [placeAreas, selectedTypes, selectedTags, favouritesOnly, rankBy, labelRows],
  );

  // Memoised so hotspotLabels (and the map overlays fed by it) keep a stable identity
  // across unrelated re-renders.
  const topAreas = useMemo(() => listAreas.slice(0, 20), [listAreas]);
  const maxMetric = topAreas.reduce((max, a) => Math.max(max, placeMetric(a, rankBy)), 1);

  const heatForMap: HeatmapPoint[] = useMemo(
    () =>
      filteredAreas.map((a) => ({
        ...a,
        weight: placeMetric(a, rankBy),
      })),
    [filteredAreas, rankBy],
  );

  const areaStats = useMemo(
    () => (areaSelection ? computeDrawnAreaStats(heatForMap, areaSelection) : null),
    [heatForMap, areaSelection],
  );

  const suggestedAreaCenter = useMemo(() => {
    if (spot) return spot;
    const first = topAreas[0] ?? allAreas[0];
    return first ? { lat: first.lat, lon: first.lon } : null;
  }, [spot, topAreas, allAreas]);

  const heatmapLayers = useMemo(() => {
    if (activeSourceIds.length <= 1) return undefined;
    return activeSourceIds.map((id, i) => ({
      id,
      points: (layerQueries[i]?.data ?? []).map((p) => ({
        ...p,
        weight: p.weight ?? p.count,
      })),
      colorToken: sources?.find((s) => s.id === id)?.color ?? null,
    }));
  }, [activeSourceIds, layerQueries, sources]);

  const hotspotLabels: HotspotLabel[] = useMemo(
    () =>
      topAreas.slice(0, 12).map((a, i) => {
        const showSettlement =
          a.settlement && !a.label.toLowerCase().includes(a.settlement.toLowerCase());
        const meta = findPlaceLabel(a, labelRows);
        return {
          lat: a.lat,
          lon: a.lon,
          label: showSettlement ? `${a.label} (${a.settlement})` : a.label,
          count: a.count,
          rank: i + 1,
          badge:
            rankBy === 'dwell' ? formatDuration(a.totalDurationMinutes) : String(a.count),
          color: isPlaceColorToken(meta?.color) ? meta.color : undefined,
        };
      }),
    [topAreas, labelRows, rankBy],
  );

  const areaKey = (a: HotspotArea) => `${a.lat},${a.lon}`;

  const homeWorkPins = useMemo(() => {
    const pins: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[] = [];
    const coordFor = (cluster: string | undefined) => {
      if (!cluster) return null;
      const fromHeat = (heatmapPoints || []).find(
        (p) => p.cluster === cluster || p.label === cluster,
      );
      if (fromHeat) return { lat: fromHeat.lat, lon: fromHeat.lon };
      const fromArea = (areas || []).find((a) => a.cluster === cluster);
      if (fromArea && Number.isFinite(fromArea.lat) && Number.isFinite(fromArea.lon)) {
        return { lat: fromArea.lat, lon: fromArea.lon };
      }
      return null;
    };
    const homeAt = coordFor(homeWork?.home?.cluster);
    if (homeAt) {
      pins.push({ kind: 'home', ...homeAt, label: homeWork!.home!.label || homeWork!.home!.cluster });
    }
    const workAt = coordFor(homeWork?.work?.cluster);
    if (workAt) {
      pins.push({ kind: 'work', ...workAt, label: homeWork!.work!.label || homeWork!.work!.cluster });
    }
    return pins;
  }, [heatmapPoints, areas, homeWork]);

  const onSelectArea = (area: HotspotArea) => {
    setSelectedKey(areaKey(area));
    setFocusTarget({ lat: area.lat, lon: area.lon, zoom: 15 });
    if (isPhone) {
      setPanelOpen(true);
      setSheetHeight('half');
    }
  };

  const listHeader = (
    <div
      className={cn(
        'border-b border-border bg-surface p-4',
        // Sticky only while compact, so an open filter block can still scroll away.
        !filtersOpen && 'sticky top-0 z-10',
      )}
    >
      <h1 className="flex items-center gap-2 text-lg font-semibold">
        <Flame size={20} className="text-train" />
        Hotspots
      </h1>
      <p className="mt-1 text-sm text-text-muted">
        {heatmapPoints
          ? `${listAreas.length} of ${placeAreas.length} places`
          : isError
            ? 'Heatmap did not load.'
            : 'Loading...'}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-text-muted">
        Tap a row for details and to zoom the map. Tags mark top spots on the map.
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          type="button"
          variant={rankBy === 'visits' ? 'default' : 'outline'}
          size="sm"
          className="flex-1"
          title="Rank places by visit count"
          onClick={() => patchFilters({ rank: 'visits' })}
        >
          Visits
        </Button>
        <Button
          type="button"
          variant={rankBy === 'dwell' ? 'default' : 'outline'}
          size="sm"
          className="flex-1"
          title="Rank places by time spent"
          onClick={() => patchFilters({ rank: 'dwell' })}
        >
          Time there
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn((filtersOpen || activeFilterCount > 0) && 'border-accent text-accent')}
          title={filtersOpen ? 'Hide filters' : 'Show date, type, tag and source filters'}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <SlidersHorizontal size={14} />
          Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>
      {filtersOpen && (
      <div className="ui-enter">
      <div className="mt-3 grid grid-cols-2 gap-2">
        <EjectField label="From" htmlFor="hotspot-from">
          <input
            id="hotspot-from"
            type="date"
            title="Heatmap start date"
            value={from}
            onChange={(e) => patchFilters({ from: e.target.value })}
            className="h-11 w-full rounded-lg border border-border bg-bg px-2 text-xs text-text"
          />
        </EjectField>
        <EjectField label="To" htmlFor="hotspot-to">
          <input
            id="hotspot-to"
            type="date"
            title="Heatmap end date"
            value={to}
            onChange={(e) => patchFilters({ to: e.target.value })}
            className="h-11 w-full rounded-lg border border-border bg-bg px-2 text-xs text-text"
          />
        </EjectField>
      </div>
      <div className="mt-3">
        <p className="mb-1 text-xs font-medium text-text-muted">Time of day</p>
        <div className="flex flex-wrap gap-1">
          {(['morning', 'daytime', 'evening', 'night'] as const).map((b) => (
            <Button
              key={b}
              type="button"
              variant={band === b ? 'default' : 'outline'}
              size="sm"
              aria-pressed={band === b}
              title={band === b ? 'Show all times of day' : BAND_TITLES[b]}
              onClick={() => patchFilters({ band: band === b ? '' : b })}
            >
              {b[0].toUpperCase() + b.slice(1)}
            </Button>
          ))}
        </div>
        <p className="mb-1 mt-2 text-xs font-medium text-text-muted">Season</p>
        <div className="flex flex-wrap gap-1">
          {(['spring', 'summer', 'autumn', 'winter'] as const).map((b) => (
            <Button
              key={b}
              type="button"
              variant={season === b ? 'default' : 'outline'}
              size="sm"
              aria-pressed={season === b}
              title={season === b ? 'Show all seasons' : `Show only ${b} visits`}
              onClick={() => patchFilters({ season: season === b ? '' : b })}
            >
              {b[0].toUpperCase() + b.slice(1)}
            </Button>
          ))}
        </div>
      </div>
      <FilterPresets />
      <Button
        type="button"
        variant={favouritesOnly ? 'default' : 'outline'}
        size="sm"
        className="mt-2 w-full"
        title="Show favourite places only"
        aria-pressed={favouritesOnly}
        onClick={() => patchFilters({ fav: !favouritesOnly })}
      >
        <Star size={14} className={favouritesOnly ? 'fill-current' : ''} />
        Favourites
      </Button>
      {typeGroups(typeOptions).length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-text-muted">Place type</p>
          <div className="flex flex-wrap gap-1">
            {typeGroups(typeOptions).map(([label, raws]) => {
              const on = raws.every((r) => selectedTypes.includes(r));
              return (
                <Button
                  key={label}
                  type="button"
                  variant={on ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={on}
                  title={on ? `Remove ${label} filter` : `Show only ${label}`}
                  onClick={() =>
                    patchFilters({
                      types: on
                        ? selectedTypes.filter((t) => !raws.includes(t))
                        : [...new Set([...selectedTypes, ...raws])],
                    })
                  }
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
      )}
      {tagOptions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {tagOptions.map((t) => {
            const on = selectedTags.includes(t);
            return (
              <Button
                key={t}
                type="button"
                variant={on ? 'default' : 'outline'}
                size="sm"
                title={on ? `Remove tag ${t}` : `Filter to tag ${t}`}
                onClick={() => patchFilters({ tags: toggleChip(selectedTags, t) })}
              >
                {t}
              </Button>
            );
          })}
        </div>
      )}
      {sources && sources.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {sources.map((s) => {
            const on = sourceIds.includes(s.id) || sourceIds.length === 0;
            return (
              <Button
                key={s.id}
                type="button"
                variant={on ? 'default' : 'outline'}
                size="sm"
                title={on ? `Hide ${s.label} heat layer` : `Show ${s.label} heat layer`}
                onClick={() =>
                  patchFilters({
                    sources: sourceIds.includes(s.id)
                      ? sourceIds.filter((id) => id !== s.id)
                      : sourceIds.length === 0
                        ? sources.filter((x) => x.id !== s.id).map((x) => x.id)
                        : [...sourceIds, s.id],
                  })
                }
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: sourceTokenVar(s.color) }}
                />
                {s.label}
              </Button>
            );
          })}
        </div>
      )}
      {hiddenLabels.length > 0 && (
        <div className="mt-4 rounded-lg border border-border bg-bg/40 p-2">
          <p className="mb-1 text-xs uppercase tracking-wide text-text-muted">Hidden places</p>
          {hiddenLabels.map((row) => (
            <div key={row.placeKey} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-xs text-text">{row.label}</span>
              {isDemo ? (
                <span className="text-xs text-text-muted">Hidden</span>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title={`Show ${row.label} on Hotspots again`}
                  onClick={() =>
                    void patchPlace({ placeKey: row.placeKey, hidden: false }).then(() => invalidate())
                  }
                >
                  <Eye size={14} />
                  Unhide
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      </div>
      )}
      <AreaDrawCard
        area={areaSelection}
        mode={areaMode}
        stats={areaStats}
        suggestedCenter={suggestedAreaCenter}
        onAreaChange={setAreaSelection}
        onModeChange={setAreaMode}
      />
    </div>
  );

  const listBody = (
    <>
      {isError && !heatmapPoints ? (
        <div className="flex flex-col items-start gap-3 p-4 text-sm text-text-muted">
          <p>The heatmap did not load. Your data is safe; this is usually a brief server hiccup.</p>
          <Button size="sm" title="Try loading the heatmap again" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : isLoading ? (
        <div className="p-4 text-sm text-text-muted">Loading heatmap data...</div>
      ) : (
        <div className="p-2">
          {topAreas.map((area, i) => {
            const key = areaKey(area);
            const selected = selectedKey === key;
            const metric = placeMetric(area, rankBy);
            const tipTitle = `${area.label}: ${
              rankBy === 'dwell' ? formatDuration(area.totalDurationMinutes) : `${area.count} visits`
            }`;
            const meta = findPlaceLabel(area, labelRows);
            return (
              <div key={key} className="mb-1">
                <button
                  type="button"
                  title={tipTitle}
                  onClick={() => onSelectArea(area)}
                  className={`flex w-full items-center gap-3 rounded p-2.5 text-left transition-colors duration-ui-emphasis ease-ui hover:bg-bg/50 ${
                    selected ? 'bg-bg/70 ring-1 ring-accent/40' : ''
                  }`}
                >
                  <div className="w-6 shrink-0 text-right font-mono text-sm text-text-muted">
                    {i + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-0.5 flex items-center gap-1 truncate text-sm">
                      {meta?.favourite && (
                        <Star size={12} className="shrink-0 fill-current text-accent" />
                      )}
                      <span className="truncate">{area.label}</span>
                    </div>
                    {hotspotSubtitle(area) && (
                      <div className="mb-1 truncate text-xs text-text-muted">{hotspotSubtitle(area)}</div>
                    )}
                    <div className="h-2 overflow-hidden rounded-full bg-bg">
                      <div
                        className="h-full rounded-full transition-[width] duration-ui-emphasis ease-ui"
                        style={{
                          width: `${(metric / maxMetric) * 100}%`,
                          background: isPlaceColorToken(meta?.color)
                            ? `var(--${meta.color})`
                            : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-sm text-text-muted">
                    {rankBy === 'dwell' ? formatDuration(area.totalDurationMinutes) : area.count}
                  </div>
                </button>
                {selected && (
                  <div className="ui-enter px-2 pb-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="mb-2 w-full"
                      title="List the days you were here, each one tap from Day View"
                      onClick={() => setSpot({ lat: area.lat, lon: area.lon })}
                    >
                      Days I was here
                    </Button>
                    <AreaDetails
                      area={area}
                      meta={meta}
                      canEdit={!isDemo}
                      twins={nearbyTwins(area, topAreas)}
                      onPatched={invalidate}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  const mapPane = (
    <div className="relative min-h-0 flex-1">
      <MapView
        heatmapPoints={heatForMap}
        heatmapLayers={heatmapLayers}
        hotspotLabels={hotspotLabels}
        homeWorkPins={homeWorkPins}
        focusTarget={focusTarget}
        sizeSignal={sizeSignal}
        onHotspotSelect={(p) => setSpot({ lat: p.lat, lon: p.lon })}
        selectedHotspot={spot}
        visitedLayer
        areaSelection={areaSelection}
        areaMode={areaMode}
        onAreaSelectionChange={setAreaSelection}
        onAreaModeChange={setAreaMode}
      />
      <AreaMapOverlay
        area={areaSelection}
        mode={areaMode}
        stats={areaStats}
        onAreaChange={setAreaSelection}
        onModeChange={setAreaMode}
      />
      <MobilePanelOpenButton
        label="Show hotspots"
        visible={!panelOpen}
        onClick={() => setPanelOpen(true)}
      />
      <MobilePanel
        open={panelOpen}
        onOpenChange={setPanelOpen}
        height={sheetHeight}
        onHeightChange={setSheetHeight}
        title="Hotspots"
        onLayoutChange={bumpSize}
      >
        {listHeader}
        {spot ? <HotspotDays point={spot} label={spotLabel} onBack={() => setSpot(null)} /> : listBody}
      </MobilePanel>
    </div>
  );

  if (isDesktop) {
    return (
      <div className="flex h-full">
        <div className="w-96 shrink-0 overflow-y-auto border-r border-border bg-surface">
          {listHeader}
          {spot ? <HotspotDays point={spot} label={spotLabel} onBack={() => setSpot(null)} /> : listBody}
        </div>
        <div className="relative min-h-0 flex-1">
          <MapView
            heatmapPoints={heatForMap}
            heatmapLayers={heatmapLayers}
            hotspotLabels={hotspotLabels}
            homeWorkPins={homeWorkPins}
            focusTarget={focusTarget}
            sizeSignal={sizeSignal}
            onHotspotSelect={(p) => setSpot({ lat: p.lat, lon: p.lon })}
            selectedHotspot={spot}
            visitedLayer
            areaSelection={areaSelection}
            areaMode={areaMode}
            onAreaSelectionChange={setAreaSelection}
            onAreaModeChange={setAreaMode}
          />
          <AreaMapOverlay
            area={areaSelection}
            mode={areaMode}
            stats={areaStats}
            onAreaChange={setAreaSelection}
            onModeChange={setAreaMode}
          />
        </div>
      </div>
    );
  }

  return <div className="relative flex h-full min-h-0">{mapPane}</div>;
}
