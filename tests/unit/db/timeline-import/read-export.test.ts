import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { EXPORT_ERRORS, readTimelineExport } from "@locations/db/pure";
import { loadTimelineFixture } from "@tests/helpers/fixtures";

const read = (content: string | Uint8Array, name = "export.json") => {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return readTimelineExport(name, new Uint8Array(bytes).buffer);
};
const fixture = (name: string) => JSON.stringify(loadTimelineFixture(name));
const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

describe("readTimelineExport: every Google shape", () => {
  it.each([
    { file: "android-timeline.json", format: "semantic", visits: 1, journeys: 1, trips: 1, mode: "car" },
    { file: "iphone-location-history.json", format: "classic", visits: 1, journeys: 1, trips: 1, mode: "car" },
    { file: "timeline-edits.json", format: "edits", visits: 1, journeys: 1, trips: 0, mode: "walking" },
    { file: "raw-locations.json", format: "records", visits: 2, journeys: 1, trips: 0, mode: "car" },
    { file: "semantic-month.json", format: "legacy", visits: 1, journeys: 1, trips: 0, mode: "bus" },
  ])("$file", async ({ file, format, visits, journeys, trips, mode }) => {
    const result = await read(fixture(file));
    expect(result.format).toBe(format);
    expect(result.parsed.visits).toHaveLength(visits);
    expect(result.parsed.activities).toHaveLength(journeys);
    expect(result.parsed.memories).toHaveLength(trips);
    expect(result.parsed.activities[0].mode).toBe(mode);
    expect([result.parsed.visits[0].lat, result.parsed.visits[0].lon]).toEqual([10, 20]);
    if (trips) expect(result.parsed.memories?.[0]).toMatchObject({ distanceKm: 105, destinations: ["fake-town"] });
  });

  it("reads a byte-order mark, and a zip of months named in another language", async () => {
    expect((await read(`\uFEFF${fixture("android-timeline.json")}`)).parsed.visits).toHaveLength(1);
    const months = zip({ "Takeout/Verlauf/2024/2024_MÄRZ.json": fixture("semantic-month.json"), "Takeout/Verlauf/2024/2024_MAI.json": fixture("semantic-month.json") });
    expect((await read(months, "takeout.zip")).parsed.visits).toHaveLength(2);
  });
});

describe("readTimelineExport: damaged and wrong files", () => {
  const settings = JSON.stringify({ timelineEnabled: true });
  it.each([
    ["an empty file", "", EXPORT_ERRORS.empty],
    ["only spaces", "  \n", EXPORT_ERRORS.empty],
    ["cut-off JSON", fixture("android-timeline.json").slice(0, 200), EXPORT_ERRORS.notJson],
    ["a web page", "<!doctype html><p>Sign in</p>", EXPORT_ERRORS.notJson],
    ["Settings.json", settings, EXPORT_ERRORS.settings],
    ["other JSON", `{"name":"x"}`, EXPORT_ERRORS.notTimeline],
    ["a bare value", "42", EXPORT_ERRORS.notTimeline],
    ["a list of something else", `[1,null,"a",{"name":"x"}]`, EXPORT_ERRORS.notTimeline],
    ["an export with no history", `{"semanticSegments":[]}`, EXPORT_ERRORS.noRecords],
    ["a shape we cannot read", `{"semanticSegments":[{"startTime":"2024-03-01T08:00:00Z","endTime":"2024-03-01T09:00:00Z","visit":{"topCandidate":{"placeLocation":{"latLng":5}}}}]}`, EXPORT_ERRORS.unreadable],
  ])("%s", async (_name, content, message) => {
    await expect(read(content)).rejects.toThrow(message);
  });

  it("says what is missing from a zip", async () => {
    await expect(read(zip({ "Takeout/photo.txt": "x" }), "a.zip")).rejects.toThrow(/no JSON files/);
    await expect(read(zip({ "Takeout/Settings.json": settings }), "a.zip")).rejects.toThrow(/Found Settings\.json/);
    await expect(read("not a zip", "a.zip")).rejects.toThrow(/Could not read zip/);
  });

  it("skips entries that cannot be real and keeps the rest", async () => {
    const good = loadTimelineFixture("iphone-location-history.json") as Record<string, unknown>[];
    const visit = good[0];
    const at = (placeLocation: string) => ({ ...visit, visit: { topCandidate: { placeLocation } } });
    const bad = [null, 7, at("geo:1e300,20"), at("geo:10,999"), { ...visit, startTime: "soon" }, { ...visit, endTime: "2001-01-01T00:00:00Z" }];
    const { parsed } = await read(JSON.stringify([...bad, ...good]));
    expect(parsed.visits).toHaveLength(1);
    expect(parsed.activities).toHaveLength(1);
  });
});
