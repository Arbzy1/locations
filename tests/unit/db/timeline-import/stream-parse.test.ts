import { describe, expect, it } from "vitest";
import {
  EXPORT_ERRORS,
  parseTimelineStream,
  readTimelineExport,
  readTimelineExportStream,
} from "@locations/db/pure";
import { loadTimelineFixture } from "@tests/helpers/fixtures";

async function* chunksOf(text: string, size: number) {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}

const fixture = (name: string) => JSON.stringify(loadTimelineFixture(name));

describe("streaming Timeline parse (issue #104)", () => {
  it.each([
    "android-timeline.json",
    "iphone-timeline.json",
    "timeline-edits.json",
    "raw-locations.json",
    "semantic-month.json",
    "semantic-segments.json",
    "classic-array.json",
    "classic-with-path.json",
  ])("%s matches the whole-file result at any chunk size", async (file) => {
    const text = fixture(file);
    const whole = await readTimelineExport("export.json", new TextEncoder().encode(text).buffer);
    for (const size of [1, 7, 64, 4096]) {
      const streamed = await readTimelineExportStream(chunksOf(text, size));
      expect(streamed.format).toBe(whole.format);
      expect(streamed.parsedCount).toBe(whole.parsedCount);
      expect(streamed.parsed).toEqual(whole.parsed);
    }
  });

  it("skips other top-level values before and after the known array", async () => {
    const doc = JSON.stringify({
      deviceTag: "phone } ] , \" tricky",
      other: { nested: [1, 2, { deep: "x" }] },
      semanticSegments: JSON.parse(fixture("semantic-segments.json")).semanticSegments,
      trailing: [true, null, "end"],
    });
    const result = await readTimelineExportStream(chunksOf(doc, 3));
    expect(result.format).toBe("semantic");
    expect(result.parsed.visits).toHaveLength(1);
  });

  it("keeps the same friendly errors as the whole-file path", async () => {
    await expect(readTimelineExportStream(chunksOf("", 1))).rejects.toThrow(EXPORT_ERRORS.empty);
    await expect(readTimelineExportStream(chunksOf("<html>no</html>", 2))).rejects.toThrow(
      EXPORT_ERRORS.notJson,
    );
    await expect(
      readTimelineExportStream(chunksOf('{"timelineEnabled":true}', 2)),
    ).rejects.toThrow(EXPORT_ERRORS.settings);
    await expect(readTimelineExportStream(chunksOf('{"name":"x"}', 2))).rejects.toThrow(
      EXPORT_ERRORS.notTimeline,
    );
    await expect(
      readTimelineExportStream(chunksOf('{"semanticSegments":[]}', 2)),
    ).rejects.toThrow(EXPORT_ERRORS.noRecords);
    await expect(
      readTimelineExportStream(chunksOf('{"semanticSegments":[{"startTime":', 2)),
    ).rejects.toThrow(EXPORT_ERRORS.notJson);
  });

  it("rejects a single absurd element with split-by-year advice", async () => {
    const big = `{"locations":[{"latitudeE7":100000000,"longitudeE7":200000000,"timestamp":"2024-06-01T10:00:00Z","pad":"${"x".repeat(5000)}"}]}`;
    await expect(
      parseTimelineStream(chunksOf(big, 128), { maxElementChars: 1024 }),
    ).rejects.toMatchObject({ kind: "tooLarge" });
    expect(EXPORT_ERRORS.tooLarge).toContain("Split the export by year");
  });

  it("reports progress and handles many small records", async () => {
    const locations = Array.from({ length: 25000 }, (_, i) => ({
      latitudeE7: 100000000,
      longitudeE7: 200000000,
      timestamp: new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString(),
    }));
    const text = JSON.stringify({ locations });
    const progress: number[] = [];
    const result = await readTimelineExportStream(chunksOf(text, 65536), {
      onProgress: (count) => progress.push(count),
    });
    expect(result.parsedCount).toBe(25000);
    expect(result.parsed.visits.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBe(25000);
  });
});
