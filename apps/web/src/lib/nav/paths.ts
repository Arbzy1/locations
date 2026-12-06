export function placePath(cluster: string) {
  return `/places/${encodeURIComponent(cluster)}`;
}

export function corridorPath(a: string, b: string) {
  return `/corridors/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
}

export function tripPath(start: string, end: string) {
  return `/trips/${start}/${end}`;
}

export type ExploreLink = { to: string; label: string; title: string; group: string };

/** The main tabs that own sub-pages. Journey Cost has its own sub-nav. */
export type SectionId = "map" | "day" | "trips" | "places" | "insights" | "settings";

export type SectionTab = {
  to: string;
  label: string;
  title: string;
  /** Other paths that count as this sub-tab (detail pages under it). */
  match?: (pathname: string) => boolean;
};

const starts = (...prefixes: string[]) => (p: string) => prefixes.some((x) => p.startsWith(x));

/**
 * Every page lives under one main tab and shows that tab's sub-tabs. This replaces the
 * old Explore menu, which mixed favourite features with account pages.
 */
export const SECTION_TABS: Record<SectionId, SectionTab[]> = {
  map: [
    { to: "/hotspots", label: "Heatmap", title: "Where you spend time", match: (p) => p === "/" || p.startsWith("/hotspots") },
    { to: "/routes", label: "Routes", title: "Journey lines", match: starts("/routes") },
    { to: "/replay", label: "Time-lapse", title: "Replay a day on the map" },
  ],
  day: [
    { to: "/day", label: "Day view", title: "One day on the map with its timeline", match: starts("/day", "/month/", "/week/") },
    { to: "/on-this-day", label: "On this day", title: "The same date in other years" },
    { to: "/compare", label: "Compare days", title: "Two dates side by side" },
    { to: "/gaps", label: "Gaps", title: "Days with no Timeline" },
  ],
  trips: [
    { to: "/trips", label: "Trips", title: "Day trips and multi-day trips", match: (p) => p === "/trips" || p === "/trips/" || /^\/trips\/\d{4}-/.test(p) || p === "/trips/new" },
    { to: "/holidays", label: "Away nights", title: "Nights away from home" },
    { to: "/commute", label: "Commute", title: "Weekday home and work trips" },
    { to: "/mileage", label: "Mileage", title: "Business mileage for an HMRC claim" },
    { to: "/weekday", label: "Weekdays vs weekends", title: "How weekends differ" },
  ],
  places: [
    { to: "/visited", label: "Where you've been", title: "Countries, cities, counties and London boroughs" },
    { to: "/places", label: "All places", title: "Every place you have stayed", match: starts("/places", "/corridors/") },
    { to: "/areas", label: "Areas", title: "Places grouped by settlement", match: starts("/areas") },
    { to: "/firsts", label: "Firsts", title: "First visit to each place" },
  ],
  insights: [
    { to: "/insights", label: "Overview", title: "Your history at a glance" },
    { to: "/review", label: "Year in review", title: "A recap of each year", match: starts("/review") },
    { to: "/badges", label: "Badges", title: "Coverage and visit badges" },
    { to: "/moving", label: "Moving history", title: "Where home was each year" },
    { to: "/anomaly", label: "Unusual days", title: "Days that broke your routine" },
    { to: "/chapters", label: "Life chapters", title: "Name periods of your life" },
  ],
  settings: [
    { to: "/settings", label: "Settings", title: "Account, data and display", match: starts("/settings") },
    { to: "/imports", label: "Import history", title: "Past imports" },
    { to: "/health", label: "Data health", title: "Duplicates and unknown modes" },
    { to: "/updates", label: "What's new", title: "Changes to the app" },
    { to: "/onboarding", label: "Getting started", title: "Verify email and import Timeline" },
  ],
};

const SECTION_NAMES: Record<SectionId, string> = {
  map: "Map",
  day: "Days",
  trips: "Trips",
  places: "Places",
  insights: "Insights",
  settings: "Settings",
};

export function tabMatches(tab: SectionTab, pathname: string): boolean {
  return tab.match ? tab.match(pathname) : pathname === tab.to;
}

/** Which main tab a path belongs to, or null (Journey Cost, Admin, legal pages). */
export function sectionFor(pathname: string): SectionId | null {
  for (const id of Object.keys(SECTION_TABS) as SectionId[]) {
    if (SECTION_TABS[id].some((t) => tabMatches(t, pathname))) return id;
  }
  return null;
}

/** Flat list for search and the "All pages" index. */
export const EXPLORE_LINKS: ExploreLink[] = (Object.keys(SECTION_TABS) as SectionId[]).flatMap((id) =>
  SECTION_TABS[id].map((t) => ({ to: t.to, label: t.label, title: t.title, group: SECTION_NAMES[id] })),
);

/** Old Explore pages folded into others; their links still land somewhere sensible. */
export const RETIRED_PATHS: Record<string, string> = {
  "/globe": "/hotspots",
  "/coverage": "/hotspots",
  "/guesses": "/insights",
};

const CATALOG_EXACT = new Set([
  "/discover",
  "/places",
  "/areas",
  "/visited",
  "/coverage",
  "/compare",
  "/replay",
  "/on-this-day",
  "/gaps",
  "/review",
  "/firsts",
  "/holidays",
  "/commute",
  "/mileage",
  "/weekday",
  "/chapters",
  "/moving",
  "/anomaly",
  "/onboarding",
  "/imports",
  "/health",
  "/admin",
  "/globe",
  "/updates",
  "/badges",
  "/guesses",
  "/trips/new",
]);

export function isCatalogPath(pathname: string): boolean {
  if (CATALOG_EXACT.has(pathname)) return true;
  if (pathname.startsWith("/admin")) return true;
  if (pathname.startsWith("/places/")) return true;
  if (pathname.startsWith("/corridors/")) return true;
  if (pathname.startsWith("/areas/")) return true;
  if (pathname.startsWith("/month/")) return true;
  if (pathname.startsWith("/week/")) return true;
  if (pathname.startsWith("/review/")) return true;
  if (/^\/trips\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/.test(pathname)) return true;
  return false;
}

export function catalogTitle(pathname: string): string {
  if (pathname.startsWith("/admin")) return "Admin";
  if (pathname.startsWith("/places")) return "Places";
  if (pathname.startsWith("/corridors")) return "Corridor";
  if (pathname.startsWith("/review")) return "Year in review";
  if (pathname.startsWith("/month/")) return "Month";
  if (pathname.startsWith("/week/")) return "Week";
  if (pathname.startsWith("/trips/")) return "Trip";
  if (pathname === "/discover") return "Discover";
  const hit = EXPLORE_LINKS.find((l) => l.to === pathname);
  return hit?.label ?? "Locations";
}

export type JourneyCostSection = "estimate" | "garage" | "history";

/** Journey cost (Brim) lives under one top-level tab with its own sub-nav. */
export function journeyCostPath(section: JourneyCostSection = "estimate", journeyId?: string) {
  const base = section === "estimate" ? "/journey-cost" : `/journey-cost/${section}`;
  return journeyId ? `${base}?journey=${encodeURIComponent(journeyId)}` : base;
}

export function journeyCostSectionFromPath(pathname: string): JourneyCostSection {
  if (pathname.startsWith("/journey-cost/garage")) return "garage";
  if (pathname.startsWith("/journey-cost/history")) return "history";
  return "estimate";
}
