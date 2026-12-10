import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, useQueries } from '@tanstack/react-query';
import type {
  DayData,
  RouteLinesResponse,
  HotspotDaysResponse,
  DaySummary,
  Overview,
  HeatmapPoint,
  MonthlyStats,
  YearlyStats,
  DayTrip,
  FunFact,
  FlightSummary,
  TrainHop,
  LowMovementDay,
  MultiDayTrip,
  Streaks,
  PlaceDeltaMonth,
  LapsedPlace,
  PersonalityTag,
  YearInReviewChapter,
  RouteProgress,
  DataSourceInfo,
  ImportStatus,
} from '../types';
import { useSession } from '../lib/auth';
import { pickLatestYearReview } from '../lib/explorer/year-review';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: 'include' });
  if (res.status === 401) {
    throw new Error('401 Unauthorized');
  }
  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

function useTenantKey() {
  const { data: session } = useSession();
  const user = session?.user as { id?: string; role?: string } | undefined;
  return user?.id ? `${user.role ?? 'user'}:${user.id}` : 'anon';
}

export function useOverview() {
  const tenantKey = useTenantKey();
  return useQuery<Overview>({
    queryKey: ['overview', tenantKey],
    queryFn: () => fetchJson('/api/overview'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useDays(opts?: { enabled?: boolean }) {
  const tenantKey = useTenantKey();
  return useQuery<DaySummary[]>({
    queryKey: ['days', tenantKey],
    queryFn: () => fetchJson('/api/days'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon' && (opts?.enabled ?? true),
  });
}

export type DayLoadProgress = {
  stage: string;
  detail?: string;
  percent: number;
  done?: number;
  total?: number;
  logs: string[];
};

const NO_DAY_DATA = 'No data for this date';
export type DayMissing = { error: string };

async function fetchDayStreaming(
  date: string,
  onProgress: (p: DayLoadProgress) => void,
  signal?: AbortSignal,
  sourceIds?: string[],
  compare?: boolean,
): Promise<DayData | DayMissing> {
  const params = new URLSearchParams({ stream: '1' });
  if (sourceIds?.length) params.set('sources', sourceIds.join(','));
  if (compare) params.set('compare', '1');
  const res = await fetch(`/api/day/${date}?${params.toString()}`, {
    credentials: 'include',
    signal,
  });
  if (res.status === 401) throw new Error('401 Unauthorized');
  if (!res.ok || !res.body) {
    throw new Error(`Request failed: ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const logs: string[] = [];
  let result: DayData | null = null;
  let streamError: string | null = null;

  // At most one progress render per frame: a busy day streams dozens of lines.
  let pending: DayLoadProgress | null = null;
  let frame: number | null = null;
  const emitProgress = (p: DayLoadProgress) => {
    pending = p;
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (pending) onProgress(pending);
      pending = null;
    });
  };
  const cancelProgress = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    pending = null;
  };

  const pushLog = (stage: string, detail?: string) => {
    const line = detail ? `${stage}: ${detail}` : stage;
    if (logs[logs.length - 1] !== line) {
      logs.push(line);
      if (logs.length > 12) logs.shift();
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const msg = JSON.parse(trimmed) as {
          type: string;
          stage?: string;
          detail?: string;
          percent?: number;
          done?: number;
          total?: number;
          data?: DayData;
          error?: string;
        };
        if (msg.type === 'progress') {
          pushLog(msg.stage ?? 'Working', msg.detail);
          emitProgress({
            stage: msg.stage ?? 'Working',
            detail: msg.detail,
            percent: msg.percent ?? 0,
            done: msg.done,
            total: msg.total,
            logs: [...logs],
          });
        } else if (msg.type === 'result' && msg.data) {
          result = msg.data;
        } else if (msg.type === 'error') {
          streamError = msg.error ?? 'Failed to load day';
        }
      }
    }
  } finally {
    cancelProgress();
  }

  // An empty day is an answer, not a failure: no retries, no error state.
  if (streamError === NO_DAY_DATA || (!streamError && !result)) return { error: NO_DAY_DATA };
  if (streamError) throw new Error(streamError);
  return result!;
}

/** `compare` also loads the OSRM-predicted line for each journey (Day View toggle). */
export function useDayData(date: string, sourceIds?: string[], opts?: { compare?: boolean }) {
  const tenantKey = useTenantKey();
  const [progress, setProgress] = useState<DayLoadProgress | null>(null);
  const sourceKey = sourceIds?.slice().sort().join(',') ?? '';
  const compare = Boolean(opts?.compare);

  const query = useQuery<DayData | DayMissing>({
    queryKey: ['day', tenantKey, date, sourceKey, compare],
    queryFn: ({ signal }) => {
      setProgress({ stage: 'Starting', percent: 0, logs: ['Starting…'] });
      return fetchDayStreaming(date, setProgress, signal, sourceIds, compare);
    },
    enabled: !!date && tenantKey !== 'anon',
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!query.isFetching) {
      // keep last progress briefly; clear when settled with data
      if (query.isSuccess) setProgress(null);
    }
  }, [query.isFetching, query.isSuccess]);

  return { ...query, progress };
}

export function useHeatmap(opts?: { sources?: string[]; from?: string; to?: string }) {
  const tenantKey = useTenantKey();
  const params = new URLSearchParams();
  if (opts?.sources?.length) params.set('sources', opts.sources.join(','));
  if (opts?.from) params.set('from', opts.from);
  if (opts?.to) params.set('to', opts.to);
  const qs = params.toString();
  return useQuery<HeatmapPoint[]>({
    queryKey: ['heatmap', tenantKey, qs],
    queryFn: () => fetchJson(`/api/heatmap${qs ? `?${qs}` : ''}`),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useHeatmapLayers(
  sourceIds: string[] | undefined,
  opts?: { from?: string; to?: string },
) {
  const tenantKey = useTenantKey();
  const ids = sourceIds ?? [];
  return useQueries({
    queries: ids.map((id) => {
      const params = new URLSearchParams();
      params.set('sources', id);
      if (opts?.from) params.set('from', opts.from);
      if (opts?.to) params.set('to', opts.to);
      const qs = params.toString();
      return {
        queryKey: ['heatmap', tenantKey, qs],
        queryFn: () => fetchJson<HeatmapPoint[]>(`/api/heatmap?${qs}`),
        staleTime: Infinity,
        enabled: tenantKey !== 'anon' && ids.length > 1,
      };
    }),
  });
}

export function useMonthlyStats() {
  const tenantKey = useTenantKey();
  return useQuery<MonthlyStats[]>({
    queryKey: ['monthly', tenantKey],
    queryFn: () => fetchJson('/api/analytics/monthly'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useYearlyStats() {
  const tenantKey = useTenantKey();
  return useQuery<YearlyStats[]>({
    queryKey: ['yearly', tenantKey],
    queryFn: () => fetchJson('/api/analytics/yearly'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useDayTrips() {
  const tenantKey = useTenantKey();
  return useQuery<DayTrip[]>({
    queryKey: ['day-trips', tenantKey],
    queryFn: () => fetchJson('/api/analytics/day-trips'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useCorridors() {
  const tenantKey = useTenantKey();
  return useQuery<{ from: string; to: string; count: number }[]>({
    queryKey: ['corridors', tenantKey],
    queryFn: () => fetchJson('/api/analytics/corridors'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useFunFacts() {
  const tenantKey = useTenantKey();
  return useQuery<FunFact[]>({
    queryKey: ['facts', tenantKey],
    queryFn: () => fetchJson('/api/analytics/facts'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useRouteProgress() {
  const tenantKey = useTenantKey();
  return useQuery<RouteProgress>({
    queryKey: ['route-progress', tenantKey],
    queryFn: () => fetchJson('/api/route-progress'),
    enabled: tenantKey !== 'anon',
    refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
  });
}

export function useSources() {
  const tenantKey = useTenantKey();
  return useQuery<DataSourceInfo[]>({
    queryKey: ['sources', tenantKey],
    queryFn: () => fetchJson('/api/sources'),
    enabled: tenantKey !== 'anon',
  });
}

export function useImportStatus(opts?: { poll?: boolean }) {
  const tenantKey = useTenantKey();
  return useQuery<ImportStatus>({
    queryKey: ['import-status', tenantKey],
    queryFn: () => fetchJson('/api/import/status'),
    enabled: tenantKey !== 'anon',
    refetchInterval: (query) => {
      const status = query.state.data?.latestJob?.status;
      const busy = status === 'pending' || status === 'processing';
      if (opts?.poll || busy) return busy ? 1500 : false;
      return false;
    },
  });
}

export function useSearch(q: string) {
  const tenantKey = useTenantKey();
  return useQuery<{
    places: { cluster: string; label?: string; lat: number; lon: number; date: string }[];
    days: { date: string }[];
  }>({
    queryKey: ['search', tenantKey, q],
    queryFn: () => fetchJson(`/api/search?q=${encodeURIComponent(q)}`),
    enabled: tenantKey !== 'anon' && q.trim().length >= 2,
    staleTime: 30_000,
  });
}

export function usePlaceLabels(opts?: { enabled?: boolean }) {
  const tenantKey = useTenantKey();
  return useQuery<{
    placeKey: string;
    label: string;
    hidden: boolean;
    favourite?: boolean;
    color?: string | null;
    tags?: string[];
  }[]>({
    queryKey: ['place-labels', tenantKey],
    queryFn: () => fetchJson('/api/places/labels'),
    enabled: tenantKey !== 'anon' && (opts?.enabled ?? true),
  });
}

export function useHomeWork() {
  const tenantKey = useTenantKey();
  return useQuery<{
    home: { cluster: string; visits: number; label?: string } | null;
    work: { cluster: string; visits: number; label?: string } | null;
  }>({
    queryKey: ['home-work', tenantKey],
    queryFn: () => fetchJson('/api/analytics/home-work'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useYearInReview() {
  const tenantKey = useTenantKey();
  return useQuery<YearInReviewChapter | null>({
    queryKey: ['year-in-review', tenantKey],
    queryFn: async () => pickLatestYearReview(await fetchJson('/api/analytics/year-in-review')),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useAreas() {
  const tenantKey = useTenantKey();
  return useQuery<{ cluster: string; visits: number; lat: number; lon: number; label?: string }[]>({
    queryKey: ['areas', tenantKey],
    queryFn: () => fetchJson('/api/analytics/areas'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useMultiDayTrips() {
  const tenantKey = useTenantKey();
  return useQuery<MultiDayTrip[]>({
    queryKey: ['multi-day', tenantKey],
    queryFn: () => fetchJson('/api/analytics/multi-day'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useFlights() {
  const tenantKey = useTenantKey();
  return useQuery<FlightSummary | []>({
    queryKey: ['flights', tenantKey],
    queryFn: () => fetchJson('/api/analytics/flights'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useTrainHops() {
  const tenantKey = useTenantKey();
  return useQuery<TrainHop[]>({
    queryKey: ['train-hops', tenantKey],
    queryFn: () => fetchJson('/api/analytics/train-hops'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useLowMovementDays() {
  const tenantKey = useTenantKey();
  return useQuery<LowMovementDay[]>({
    queryKey: ['low-movement', tenantKey],
    queryFn: () => fetchJson('/api/analytics/low-movement'),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

/** Whether the server has flagged this account's statistics for a browser rebuild. */
export function useAggregatesStatus(enabled: boolean) {
  const tenantKey = useTenantKey();
  return useQuery<{ stale: boolean; modeVersion: number | null }>({
    queryKey: ['aggregates-status', tenantKey],
    queryFn: () => fetchJson('/api/aggregates/status'),
    enabled: enabled && tenantKey !== 'anon',
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useInvalidateLocationQueries() {
  const queryClient = useQueryClient();
  const tenantKey = useTenantKey();
  return useCallback(() => {
    void queryClient.invalidateQueries({
      predicate: (q) => {
        const key = q.queryKey[1];
        return key === tenantKey;
      },
    });
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  }, [queryClient, tenantKey]);
}

export type ClusterItem = {
  cluster: string;
  label: string;
  visits: number;
  duration_minutes: number;
  lat: number;
  lon: number;
  first: string;
  last: string;
};

export function useClusters(q: string, sort: string, cursor?: string | null) {
  const tenantKey = useTenantKey();
  const params = new URLSearchParams({
    q,
    sort,
    limit: '80',
  });
  if (cursor) params.set('cursor', cursor);
  return useQuery<{
    clusters: ClusterItem[];
    cursor: string | null;
  }>({
    queryKey: ['clusters', tenantKey, q, sort, cursor ?? ''],
    queryFn: () => fetchJson(`/api/clusters?${params.toString()}`),
    enabled: tenantKey !== 'anon',
  });
}

export function useCluster(key: string, timezone?: string | null) {
  const tenantKey = useTenantKey();
  const qs = timezone ? `?tz=${encodeURIComponent(timezone)}` : '';
  return useQuery<{
    cluster: string;
    label: string;
    hidden: boolean;
    visits: number;
    duration_minutes: number;
    lat: number;
    lon: number;
    first: string;
    last: string;
    timezone?: string;
    hour_histogram: number[];
    corridors: { from: string; to: string; count: number }[];
    merged_from?: number;
  }>({
    queryKey: ['cluster', tenantKey, key, timezone ?? ''],
    queryFn: () => fetchJson(`/api/clusters/${encodeURIComponent(key)}${qs}`),
    enabled: tenantKey !== 'anon' && !!key,
  });
}

export type ClusterVisitRow = {
  date: string;
  start: string;
  end: string;
  duration_minutes: number;
  semantic_type: string;
  lat: number;
  lon: number;
};

export function useClusterVisits(
  key: string,
  opts?: { from?: string; to?: string; cursor?: string | null; limit?: number },
) {
  const tenantKey = useTenantKey();
  const params = new URLSearchParams({ limit: String(opts?.limit ?? 40) });
  if (opts?.from) params.set('from', opts.from);
  if (opts?.to) params.set('to', opts.to);
  if (opts?.cursor) params.set('cursor', opts.cursor);
  const qs = params.toString();
  return useQuery<{
    visits: ClusterVisitRow[];
    cursor: string | null;
  }>({
    queryKey: ['cluster-visits', tenantKey, key, qs],
    queryFn: () => fetchJson(`/api/clusters/${encodeURIComponent(key)}/visits?${qs}`),
    enabled: tenantKey !== 'anon' && !!key,
  });
}

export function useCorridorDetail(a: string, b: string) {
  const tenantKey = useTenantKey();
  return useQuery<{
    from: string;
    to: string;
    count: number;
    from_lat: number | null;
    from_lon: number | null;
    to_lat: number | null;
    to_lon: number | null;
    transitions: { date: string; from: string; to: string; mode: string; duration_minutes: number }[];
  }>({
    queryKey: ['corridor', tenantKey, a, b],
    queryFn: () => fetchJson(`/api/corridors/${encodeURIComponent(a)}/${encodeURIComponent(b)}`),
    enabled: tenantKey !== 'anon' && !!a && !!b,
  });
}

export function useTripRange(start: string, end: string) {
  const tenantKey = useTenantKey();
  return useQuery<{
    start: string;
    end: string;
    dates: string[];
    truncated: boolean;
    total_miles: number;
    visits: {
      start: string;
      end: string;
      lat: number;
      lon: number;
      cluster: string;
      semantic_type: string;
      duration_minutes: number;
    }[];
    activities: {
      start: string;
      end: string;
      start_lat: number;
      start_lon: number;
      end_lat: number;
      end_lon: number;
      mode: string;
      distance_meters: number;
      duration_minutes: number;
    }[];
  }>({
    queryKey: ['trip-range', tenantKey, start, end],
    queryFn: () => fetchJson(`/api/trip-range/${start}/${end}`),
    enabled: tenantKey !== 'anon' && !!start && !!end,
  });
}

async function mutateJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
    ...init,
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return body;
}

export type NamedTripRecord = {
  id: string;
  name: string;
  start: string;
  end: string;
  dates: string[];
};

export function useNamedTrips() {
  const tenantKey = useTenantKey();
  return useQuery<NamedTripRecord[]>({
    queryKey: ['named-trips', tenantKey],
    queryFn: () => fetchJson('/api/trips'),
    enabled: tenantKey !== 'anon',
  });
}

export function useCreateNamedTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; start: string; end: string; dates?: string[] }) =>
      mutateJson<NamedTripRecord>('/api/trips', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['named-trips'] });
    },
  });
}

export function useUpdateNamedTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; name: string; start: string; end: string; dates?: string[] }) =>
      mutateJson<NamedTripRecord>(`/api/trips/${encodeURIComponent(input.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: input.name,
          start: input.start,
          end: input.end,
          dates: input.dates,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['named-trips'] });
    },
  });
}

export function useDeleteNamedTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      mutateJson<{ ok: boolean }>(`/api/trips/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['named-trips'] });
    },
  });
}

export type ChapterRecord = {
  id: string;
  name: string;
  start: string;
  end: string;
};

export function useChapters() {
  const tenantKey = useTenantKey();
  return useQuery<ChapterRecord[]>({
    queryKey: ['chapters', tenantKey],
    queryFn: () => fetchJson('/api/chapters'),
    enabled: tenantKey !== 'anon',
  });
}

export function useCreateChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; start: string; end: string }) =>
      mutateJson<ChapterRecord>('/api/chapters', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chapters'] });
    },
  });
}

export function useUpdateChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; name: string; start: string; end: string }) =>
      mutateJson<ChapterRecord>(`/api/chapters/${encodeURIComponent(input.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: input.name,
          start: input.start,
          end: input.end,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chapters'] });
    },
  });
}

export function useDeleteChapter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      mutateJson<{ ok: boolean }>(`/api/chapters/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['chapters'] });
    },
  });
}

export function useImportJobs() {
  const tenantKey = useTenantKey();
  return useQuery<
    {
      id: string;
      sourceId: string;
      status: string;
      error: string | null;
      visitCount: number | null;
      activityCount: number | null;
      parsedCount: number | null;
      merge?: boolean;
      chosenFile?: string | null;
      createdAt: string;
      updatedAt: string;
    }[]
  >({
    queryKey: ['import-jobs', tenantKey],
    queryFn: () => fetchJson('/api/import/jobs'),
    enabled: tenantKey !== 'anon',
  });
}

export function useAdminStats() {
  const tenantKey = useTenantKey();
  return useQuery<{
    visitCount: number;
    sourceCount: number;
    latestJobStatus: string | null;
    recentJobCount: number;
    stuckJobCount: number;
    stuckJobs: {
      id: string;
      status: string;
      ageMinutes: number;
      parsedCount: number;
      visitCount: number;
      error: string | null;
    }[];
    recentJobs: {
      id: string;
      status: string;
      ageMinutes: number;
      parsedCount: number;
      visitCount: number;
      error: string | null;
    }[];
  }>({
    queryKey: ['admin-stats', tenantKey],
    queryFn: () => fetchJson('/api/admin/stats'),
    enabled: tenantKey !== 'anon',
    retry: false,
  });
}

export function useCachedAnalytics<T>(key: string) {
  const tenantKey = useTenantKey();
  return useQuery<T>({
    queryKey: ['analytics', tenantKey, key],
    queryFn: () => fetchJson(`/api/analytics/${key}`),
    staleTime: Infinity,
    enabled: tenantKey !== 'anon',
  });
}

export function useYearReview(year?: number) {
  const tenantKey = useTenantKey();
  const qs = year ? `?year=${year}` : '';
  return useQuery<YearInReviewChapter | null>({
    queryKey: ['year-in-review', tenantKey, year ?? 'latest'],
    queryFn: async () => {
      const data = await fetchJson(`/api/analytics/year-in-review${qs}`);
      if (year) {
        if (!data || Array.isArray(data)) return null;
        return data as YearInReviewChapter;
      }
      return pickLatestYearReview(data);
    },
    staleTime: Infinity,
    enabled: tenantKey !== 'anon' && (year == null || Number.isFinite(year)),
  });
}

export function useStreaks() {
  return useCachedAnalytics<Streaks | []>('streaks');
}

export function usePlaceDeltas() {
  return useCachedAnalytics<(PlaceDeltaMonth & { labels?: Record<string, string> })[] | []>('place-deltas');
}

export function useLapsedPlaces() {
  return useCachedAnalytics<(LapsedPlace & { label?: string })[] | []>('lapsed-places');
}

export function useHourOfWeek() {
  return useCachedAnalytics<number[][] | []>('hour-of-week');
}

export function usePersonality() {
  return useCachedAnalytics<PersonalityTag[] | []>('personality');
}

export type PublicConfig = {
  signupDisabled?: boolean;
  googleAuth?: boolean;
  /** Set when sign-in pages must show Cloudflare Turnstile. */
  turnstileSiteKey?: string | null;
  globe?: boolean;
  billingConfigured?: boolean;
  /** Server forwards browser errors to its error tracker. */
  errorReports?: boolean;
  customTiles?: boolean;
  customTileHosts?: string[];
  mapTileDark?: string;
  mapTileLight?: string;
  mapAttr?: string;
  mapStyleDark?: string | null;
  mapStyleLight?: string | null;
  flags?: { globe?: boolean; demoTour?: boolean; landing?: boolean };
};

export function usePublicConfig() {
  return useQuery<PublicConfig>({
    queryKey: ['public-config'],
    queryFn: () => fetchJson('/api/config'),
    staleTime: 60_000,
  });
}

/** Every journey line in a date range, as recorded (Routes view). */
export function useRouteLines(opts: { from: string; to: string; sources?: string[] }) {
  const tenantKey = useTenantKey();
  const params = new URLSearchParams({ from: opts.from, to: opts.to });
  if (opts.sources?.length) params.set('sources', opts.sources.join(','));
  const qs = params.toString();
  return useQuery<RouteLinesResponse>({
    queryKey: ['routes', tenantKey, qs],
    queryFn: () => fetchJson(`/api/routes?${qs}`),
    enabled: tenantKey !== 'anon' && Boolean(opts.from && opts.to),
    staleTime: Infinity,
    placeholderData: (prev) => prev,
  });
}

export type RangeSummary = {
  from: string;
  to: string;
  days_with_data: number;
  miles: number;
  journeys: number;
  visits: number;
  places: number;
  modes: Record<string, { journeys: number; miles: number }>;
};

export type RangeInsights = {
  current: RangeSummary;
  last_year: RangeSummary;
  top_places: { key: string; label: string; minutes: number; visits: number; members?: number }[];
  new_places: { count: number; sample: { key: string; label: string }[] };
  merge_suggestions?: { keys: string[]; labels: string[] }[];
  merge_near_m?: number;
};

/** Insights for any period, with the same dates last year. */
export function useRangeInsights(range: { from: string; to: string }) {
  const tenantKey = useTenantKey();
  const qs = new URLSearchParams(range).toString();
  return useQuery<RangeInsights>({
    queryKey: ['insights-range', tenantKey, qs],
    queryFn: async () => {
      const res = await fetch(`/api/insights/range?${qs}`, { credentials: 'include' });
      // Keep the server's reason (e.g. a bad date) so the card can say what went wrong.
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(res.status === 401 ? '401 Unauthorized' : body.error || `Request failed: ${res.status}`);
      }
      return res.json() as Promise<RangeInsights>;
    },
    enabled: tenantKey !== 'anon' && Boolean(range.from && range.to && range.from <= range.to),
    staleTime: Infinity,
    placeholderData: (prev) => prev,
  });
}

export type OnThisDay = {
  date: string;
  years: {
    date: string;
    years_ago: number;
    miles: number;
    visits: number;
    journeys: number;
    modes: Record<string, number>;
    places: { key: string; label: string }[];
  }[];
};

/** The same calendar day in earlier years. */
export function useOnThisDay(date: string) {
  const tenantKey = useTenantKey();
  return useQuery<OnThisDay>({
    queryKey: ['on-this-day', tenantKey, date],
    queryFn: () => fetchJson(`/api/on-this-day?date=${encodeURIComponent(date)}`),
    enabled: tenantKey !== 'anon' && Boolean(date),
    staleTime: Infinity,
  });
}

/** Days with a stay at a hotspot, newest first. */
export function useHotspotDays(point: { lat: number; lon: number } | null, radiusM?: number) {
  const tenantKey = useTenantKey();
  const params = point
    ? new URLSearchParams({
        lat: String(point.lat),
        lon: String(point.lon),
        ...(radiusM != null ? { radius_m: String(radiusM) } : {}),
      })
    : null;
  const qs = params ? params.toString() : '';
  return useQuery<HotspotDaysResponse>({
    queryKey: ['hotspot-days', tenantKey, qs],
    queryFn: () => fetchJson(`/api/hotspots/days?${qs}`),
    enabled: tenantKey !== 'anon' && Boolean(point),
    staleTime: Infinity,
  });
}

/** Visit points on a ~100 m grid, journey ends, and GPS track cells (~1 km), for Where you've been. */
export function useAreaPoints(enabled = true) {
  const tenantKey = useTenantKey();
  return useQuery<{
    points: import('../lib/explorer/area-stats').AreaPoint[];
    ends?: import('../lib/explorer/area-stats').BriefPoint[];
    passes?: import('../lib/explorer/area-stats').BriefPoint[];
  }>({
    queryKey: ['area-points', tenantKey],
    queryFn: () => fetchJson('/api/areas/points'),
    staleTime: Infinity,
    enabled: enabled && tenantKey !== 'anon',
  });
}

export type AreaDay = { date: string; stays: number; journeys: number; passed: boolean };

/** The days spent in (or passed through) one area, from its map cells. */
export function useAreaDays(code: string | null, cells: import('../lib/explorer/area-stats').AreaCells | undefined) {
  const tenantKey = useTenantKey();
  return useQuery<{ days: AreaDay[] }>({
    queryKey: ['area-days', tenantKey, code],
    queryFn: () =>
      mutateJson('/api/areas/days', { method: 'POST', body: JSON.stringify({ stays: cells!.stays, passes: cells!.passes }) }),
    enabled: tenantKey !== 'anon' && !!code && !!cells,
    staleTime: Infinity,
  });
}

/** Boundary files shipped in public/geo; they never change between deploys. */
export function useGeoFile<T>(name: string, enabled = true) {
  return useQuery<T>({
    queryKey: ['geo', name],
    queryFn: async () => {
      const res = await fetch(`/geo/${name}`);
      if (!res.ok) throw new Error(`Could not load ${name}`);
      return res.json() as Promise<T>;
    },
    staleTime: Infinity,
    gcTime: Infinity,
    enabled,
  });
}

export type TripSummary = { knows_home: boolean; days: import('../lib/explorer/trip-story').TripDayFacts[] };

/** Per-day facts used to say what happened on a trip; disabled until a range is known. */
export function useTripSummary(range: { from: string; to: string } | null) {
  const tenantKey = useTenantKey();
  const qs = range ? new URLSearchParams(range).toString() : '';
  return useQuery<TripSummary>({
    queryKey: ['trip-summary', tenantKey, qs],
    queryFn: () => fetchJson(`/api/trips/summary?${qs}`),
    staleTime: 5 * 60_000,
    enabled: tenantKey !== 'anon' && Boolean(range),
  });
}

export type HiddenItem = {
  kind: 'visit' | 'activity';
  start: string;
  end: string | null;
  name?: string | null;
  place_key: string | null;
  lat: number | null;
  lon: number | null;
  mode: string | null;
  distance_meters: number | null;
};

/** Stays and journeys the user hid on one day, for Restore. */
export function useHiddenItems(date: string | null, enabled = true) {
  const tenantKey = useTenantKey();
  return useQuery<{ items: HiddenItem[] }>({
    queryKey: ['hidden-items', tenantKey, date],
    queryFn: () => fetchJson(`/api/timeline/hidden?date=${encodeURIComponent(date!)}`),
    enabled: enabled && tenantKey !== 'anon' && !!date,
  });
}

export type MileageJourney = {
  start: string;
  end: string;
  date: string;
  distanceMeters: number;
  business: boolean;
  purpose: string | null;
  fromName: string | null;
  fromKey: string | null;
  toName: string | null;
  toKey: string | null;
};

export type MileageList = {
  taxYear: number;
  latestTaxYear: number | null;
  label: string;
  from: string;
  to: string;
  journeys: MileageJourney[];
  truncated: boolean;
};

/** Car journeys in one UK tax year (null: the latest with any), with business flag and purpose. */
export function useMileage(taxYear: number | null, allowed = true) {
  const tenantKey = useTenantKey();
  return useQuery<MileageList>({
    queryKey: ['mileage', tenantKey, taxYear],
    queryFn: () => fetchJson(taxYear === null ? '/api/mileage' : `/api/mileage?taxYear=${taxYear}`),
    enabled: tenantKey !== 'anon' && allowed,
  });
}

/** Phone sync: whether it is on for this server, and what the phone has sent. */
export function useLiveStatus() {
  const tenantKey = useTenantKey();
  return useQuery<import('../lib/live/status').LiveStatusResponse>({
    queryKey: ['live-status', tenantKey],
    queryFn: () => fetchJson('/api/live/status'),
    enabled: tenantKey !== 'anon',
    refetchInterval: 60_000,
  });
}
