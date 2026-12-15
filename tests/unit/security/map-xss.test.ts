import { describe, expect, it } from "vitest";
import * as markers from "@locations/web/lib/map/mapMarkers";
import * as popups from "@locations/web/lib/map/mapPopups";
import type { Activity, Connector, RouteLine, Visit } from "@locations/web/types";
import { HOSTILE_STRINGS, htmlProblems } from "@tests/helpers/html-safety";

const THUMB = "data:image/jpeg;base64,AAAA";
const at = { lat: 10, lon: 20 };
const from = "2024-01-01T10:00:00Z";
const to = "2024-01-01T11:00:00Z";

const visit = (s: string): Visit => ({
  ...at, start: from, end: to, cluster: s, semantic_type: s, place_name: s, place_short_address: s,
  arrived_by: s, departed_by: s, duration_minutes: 60, moved_m: 5, fix_count: 3,
});
const activity = (s: string): Activity => ({
  start: from, end: to, start_lat: 10, start_lon: 20, end_lat: 11, end_lon: 21, mode: s, google_mode: s, mode_detected: true,
  distance_meters: 400, duration_minutes: 60, from_place: s, to_place: s, via_places: [s, s], is_rail: true,
  steps: [{ name: s, distance_meters: 100 }] as Activity["steps"],
});
const connector = (s: string): Connector => ({
  from_time: from, to_time: to, from_lat: 10, from_lon: 20, to_lat: 11, to_lon: 21, route_geometry: [], steps: [],
  distance_meters: 80, is_routed: false, from_label: s, to_label: s,
});
const photo = (s: string, thumb: string | null) => ({ ...at, id: s, time: s, thumb, placed: "gps" as const });

/** Every exported *Html builder, with the hostile string in each text field it takes. */
const BUILDERS: Record<string, (s: string) => string> = {
  visitPopupHtml: (s) => popups.visitPopupHtml(visit(s), 0, 1, "2024-01-01"),
  activityPopupHtml: (s) => popups.activityPopupHtml(activity(s), 0, 1, "var(--walk)", "mi"),
  connectorPopupHtml: (s) => popups.connectorPopupHtml(connector(s), "mi"),
  routeLinePopupHtml: (s) => popups.routeLinePopupHtml({ mode: s, date: s, start: from, miles: 1, recorded: true } as RouteLine, "mi"),
  areaPopupHtml: (s) => markers.areaPopupHtml({ ...at, label: s, visits: 2 }),
  homeWorkPopupHtml: (s) => markers.homeWorkPopupHtml(s, { ...at, label: s }),
  gpsFixPopupHtml: (s) => markers.gpsFixPopupHtml({ time: s, mode: s, index: 1, total: 2, gapMin: 3 }),
  photoMarkerHtml: (s) => markers.photoMarkerHtml(photo(s, THUMB)) + markers.photoMarkerHtml(photo(s, s)),
  photoPopupHtml: (s) => markers.photoPopupHtml(photo(s, THUMB)) + markers.photoPopupHtml(photo(s, `${THUMB}${s}`)),
  hotspotLabelHtml: (s) => markers.hotspotLabelHtml({ label: s, badge: s, rank: 1, color: s }),
  journeyBadgeHtml: (s) => markers.journeyBadgeHtml({ label: s, number: 1, color: "#123456", dim: false }),
  stopLabelHtml: (s) => markers.stopLabelHtml({ number: 1, place: s, stay: s }),
  homeWorkPinHtml: (s) => markers.homeWorkPinHtml({ label: s, color: s }),
  stopNumberHtml: (s) => markers.stopNumberHtml({ number: 1, color: s }),
  arrowHtml: (s) => markers.arrowHtml({ angle: 90, color: s, dim: true }),
  journeyLabelHtml: (s) => markers.journeyLabelHtml({ time: s, mode: s, color: "#123456" }),
};

describe("map HTML with hostile text", () => {
  it("covers every exported builder", () => {
    const exported = [...Object.keys(popups), ...Object.keys(markers)].filter((name) => name.endsWith("Html")).sort();
    expect(Object.keys(BUILDERS).sort()).toEqual(exported);
  });

  it.each(Object.entries(BUILDERS))("%s lets nothing through", (_name, build) => {
    for (const hostile of HOSTILE_STRINGS) expect(htmlProblems(build(hostile)), hostile.slice(0, 60)).toEqual([]);
  });

  it.each(Object.entries(BUILDERS))("%s has no style attribute, which the CSP would drop", (_name, build) => {
    expect(build("Tea room")).not.toMatch(/\sstyle=/);
  });

  it("still shows ordinary names as written", () => {
    expect(BUILDERS.stopLabelHtml("Tom & Jo's \"Café\"")).toContain("Tom &amp; Jo&#39;s &quot;Café&quot;");
    expect(markers.photoPopupHtml(photo("12:00", THUMB))).toContain(`<img src="${THUMB}"`);
  });
});

describe("htmlProblems", () => {
  it("rejects each kind of unsafe HTML, so the tests above can fail", () => {
    for (const hostile of HOSTILE_STRINGS.filter((s) => s.includes("<"))) {
      expect(htmlProblems(`<div>${hostile}</div>`), hostile.slice(0, 60)).not.toEqual([]);
    }
    expect(htmlProblems(`<div title="" onfocus="alert(1)">x</div>`)).toEqual(["attribute onfocus"]);
    expect(htmlProblems(`<a href="javascript:alert(1)">x</a>`)).toHaveLength(1);
  });
});
