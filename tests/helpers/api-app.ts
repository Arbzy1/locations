import { vi } from "vitest";
import type { Env } from "@locations/api/env";
import { testEnv, testExecutionCtx } from "./env";

type App = {
  request: (
    path: string,
    init?: RequestInit,
    env?: Env,
    executionCtx?: ExecutionContext,
  ) => Promise<Response> | Response;
};

export function sessionUser(
  overrides: {
    id?: string;
    email?: string;
    name?: string;
    role?: string;
    emailVerified?: boolean;
  } = {},
) {
  return {
    user: {
      id: overrides.id ?? "user-a",
      email: overrides.email ?? "a@example.com",
      name: overrides.name ?? "User A",
      role: overrides.role ?? "user",
      emailVerified: overrides.emailVerified ?? false,
    },
  };
}

export function createServicesMock(overrides: Record<string, unknown> = {}) {
  return {
    getDb: vi.fn(() => ({})),
    configureGeoEndpoints: vi.fn(),
    getOverview: vi.fn(async () => ({ ok: true })),
    getDays: vi.fn(async () => []),
    getDay: vi.fn(),
    getCacheDb: vi.fn(() => ({})),
    closeDb: vi.fn(async () => undefined),
    loadDayRows: vi.fn(async () => null),
    buildDay: vi.fn(),
    getHeatmap: vi.fn(async () => []),
    enrichHeatmapSettlements: vi.fn(async (_db: unknown, points: unknown) => points ?? []),
    getAnalytics: vi.fn(async () => []),
    getRouteProgress: vi.fn(async () => ({})),
    resolveCoords: vi.fn(async () => ({ name: "Unknown", address: "" })),
    listSources: vi.fn(async () => []),
    getSourceById: vi.fn(async () => null),
    renameSource: vi.fn(async () => ({ error: "Source not found" as const })),
    patchSource: vi.fn(async () => ({ error: "Source not found" as const })),
    removeSource: vi.fn(async () => ({ error: "Source not found" as const })),
    getImportStatus: vi.fn(async () => ({})),
    createImportJob: vi.fn(),
    getActiveImportJob: vi.fn(async () => null),
    previewImport: vi.fn(),
    deleteTenantDateRange: vi.fn(async () => ({ visitCount: 0, activityCount: 0, days: 0 })),
    rewarmRoutes: vi.fn(async () => ({ warmed: 0, remaining: 0, cap: 100 })),
    ensureDataSource: vi.fn(),
    importSourceData: vi.fn(),
    updateImportJob: vi.fn(),
    getImportJob: vi.fn(),
    emailForTenant: vi.fn(async () => null),
    getSubscription: vi.fn(async () => null),
    getUserSettings: vi.fn(async () => ({ distanceUnit: "mi" })),
    searchTenant: vi.fn(async () => ({ places: [], days: [] })),
    upsertUserSettings: vi.fn(),
    upsertPlaceLabel: vi.fn(),
    listPlaceLabels: vi.fn(async () => []),
    listFilterPresets: vi.fn(async () => []),
    saveFilterPreset: vi.fn(async () => ({ error: "Invalid saved view" })),
    deleteFilterPreset: vi.fn(async () => false),
    listClusters: vi.fn(async () => ({ clusters: [], cursor: null })),
    getExportRows: vi.fn(async () => ({ visits: [], journeys: [] })),
    getOnThisDay: vi.fn(async () => ({ date: "2024-06-01", years: [] })),
    saveTimelineOverride: vi.fn(async () => ({ error: "Not found" as const, status: 404 as const })),
    hideItem: vi.fn(async () => ({ ok: true })),
    restoreItem: vi.fn(async () => ({ ok: true })),
    listHidden: vi.fn(async () => []),
    listMileage: vi.fn(async () => ({ taxYear: 2024, latestTaxYear: 2024, label: "2024/25", from: "2024-04-06", to: "2025-04-05", journeys: [], truncated: false })),
    markBusinessJourneys: vi.fn(async () => ({ updated: 1, business: true, purpose: undefined })),
    editVisit: vi.fn(async () => ({ ok: true, start: "2024-06-01T09:00:00Z" })),
    addManualVisit: vi.fn(async () => ({ ok: true, start: "2024-06-01T09:00:00Z" })),
    splitVisit: vi.fn(async () => ({ ok: true, starts: [] })),
    mergeVisits: vi.fn(async () => ({ ok: true, start: "2024-06-01T09:00:00Z", hiddenJourneys: 0 })),
    getAreaPoints: vi.fn(async () => ({ points: [], ends: [], passes: [] })),
    getAreaDays: vi.fn(async () => ({ days: [] })),
    getTripDaySummaries: vi.fn(async () => ({ knows_home: true, days: [] })),
    getRangeInsights: vi.fn(async () => ({ current: {}, last_year: {}, top_places: [], new_places: { count: 0, sample: [] } })),
    deletePlaceData: vi.fn(async () => ({ error: "Place not found" as const, status: 404 as const })),
    applyRetention: vi.fn(async () => ({ visitCount: 0, activityCount: 0, days: 0 })),
    RETENTION_YEAR_OPTIONS: [1, 2, 3, 5, 10],
    getCluster: vi.fn(async () => null),
    listClusterVisits: vi.fn(async () => ({ visits: [], cursor: null })),
    getCorridorDetail: vi.fn(async () => null),
    getTripRange: vi.fn(async () => ({})),
    getRouteLines: vi.fn(async () => ({ lines: [] })),
    getHotspotDays: vi.fn(async () => ({ days: [] })),
    listNamedTrips: vi.fn(async () => []),
    upsertNamedTrip: vi.fn(async () => ({})),
    deleteNamedTrip: vi.fn(async () => ({ ok: true })),
    listChapters: vi.fn(async () => []),
    upsertChapter: vi.fn(async () => ({})),
    deleteChapter: vi.fn(async () => ({ ok: true })),
    listImportJobs: vi.fn(async () => []),
    staffTenantStats: vi.fn(async () => ({
      visitCount: 0,
      sourceCount: 0,
      latestJobStatus: null,
      recentJobCount: 0,
      stuckJobCount: 0,
      stuckJobs: [],
      recentJobs: [],
    })),
    pingDatabase: vi.fn(async () => true),
    wipeTenantData: vi.fn(),
    getAccountExportPayload: vi.fn(async () => ({
      overview: { total_visits: 0, total_activities: 0, date_range: ["", ""] as [string, string], days_with_data: 0, unique_places: 0 },
      sources: [],
      settings: { distanceUnit: "mi" },
      labels: [],
      filterPresets: [],
      namedTrips: [],
      lifeChapters: [],
      timelineOverrides: [],
      subscription: null,
      dayStats: [],
      analytics: [],
      importJobs: [],
      exportJobs: [],
      journeyCost: {
        vehicles: [],
        tariffs: [],
        calibrations: [],
        fillUps: [],
        journeys: [],
        savedPlaces: [],
        settings: null,
      },
    })),
    createExportJob: vi.fn(),
    getExportJob: vi.fn(async () => null),
    getActiveExportJob: vi.fn(async () => null),
    updateExportJob: vi.fn(),
    listVisitExportPage: vi.fn(async () => []),
    listActivityExportPage: vi.fn(async () => []),
    patchSource: vi.fn(async () => ({ error: "Source not found" as const })),
    previewImport: vi.fn(async () => ({})),
    deleteTenantDateRange: vi.fn(async () => ({ ok: true })),
    rewarmRoutes: vi.fn(async () => ({ ok: true })),
    ...overrides,
  };
}

export function requestApp(
  app: App,
  path: string,
  init?: RequestInit,
  env: Env = testEnv(),
  executionCtx: ExecutionContext = testExecutionCtx(),
) {
  return app.request(path, init, env, executionCtx);
}
