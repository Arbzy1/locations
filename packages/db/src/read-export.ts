/**
 * From the bytes of a chosen file to stays and journeys, with an error message a person
 * can act on for every way a file can be wrong. Pure, so the import worker and the tests
 * run the same code.
 */
import { extractTimelineJsonFromZip, isZipMagic } from "./takeout-zip.js";
import type { ParsedTimeline, TimelineFormat } from "./timeline-parse.js";
import { parseTimelineStream, TimelineStreamError } from "./stream-parse.js";

export const EXPORT_ERRORS = {
  empty: "This file is empty. Export your Timeline again, or download the Takeout .zip again.",
  notJson:
    "This file could not be read as JSON. Choose the original .json from your phone, or download the Takeout .zip again.",
  settings:
    "This is Settings.json, which only holds preferences. Choose Timeline.json or location-history.json, or the Takeout ZIP containing Location History.",
  notTimeline:
    "This JSON does not contain Timeline history. Choose the file from Export Timeline data, or a Takeout ZIP containing Location History.",
  noRecords:
    "This is a Timeline export, but it has no visits or journeys in it. Check that Timeline shows your history on the phone, then export it again.",
  unreadable:
    "This looks like a Timeline export, but Locations could not read it. Google may have changed the format. Please report it and do not attach the file, because it contains your location history.",
  tooLarge:
    "This file is too large to read in one go. Split the export by year (or export a shorter date range) and import the pieces one at a time.",
} as const;

export type TimelineExport = {
  format: TimelineFormat;
  parsedCount: number;
  chosenPath: string | null;
  candidates: string[];
  parsed: ParsedTimeline;
};

export async function readTimelineExport(name: string, bytes: ArrayBuffer): Promise<TimelineExport> {
  if (bytes.byteLength === 0) throw new Error(EXPORT_ERRORS.empty);
  if (name.toLowerCase().endsWith(".zip") || isZipMagic(bytes)) {
    const { text, chosenPath, candidates } = await extractTimelineJsonFromZip(bytes);
    const result = await parseExportText(text);
    return { ...result, chosenPath, candidates };
  }
  // TextDecoder drops the byte-order mark some exports start with.
  const text = new TextDecoder().decode(bytes);
  const result = await parseExportText(text);
  return { ...result, chosenPath: null, candidates: [] };
}

/**
 * Streaming form for the import worker (issue #104): text chunks from the
 * file, one record at a time, so a very large export never exists whole in
 * memory. Zip files still go through readTimelineExport (their uncompressed
 * size is capped in takeout-zip.ts).
 */
export async function readTimelineExportStream(
  chunks: AsyncIterable<string>,
  opts: { onProgress?: (elements: number, bytes: number) => void } = {},
): Promise<TimelineExport> {
  const result = await parseExportChunks(chunks, opts);
  return { ...result, chosenPath: null, candidates: [] };
}

async function parseExportText(text: string) {
  if (!text.trim()) throw new Error(EXPORT_ERRORS.empty);
  async function* slices() {
    const SLICE = 1024 * 1024;
    for (let i = 0; i < text.length; i += SLICE) yield text.slice(i, i + SLICE);
  }
  return parseExportChunks(slices());
}

async function parseExportChunks(
  chunks: AsyncIterable<string>,
  opts: { onProgress?: (elements: number, bytes: number) => void } = {},
) {
  try {
    return await parseTimelineStream(chunks, opts);
  } catch (err) {
    if (err instanceof TimelineStreamError) {
      switch (err.kind) {
        case "empty":
          throw new Error(EXPORT_ERRORS.empty);
        case "notJson":
          throw new Error(EXPORT_ERRORS.notJson);
        case "settings":
          throw new Error(EXPORT_ERRORS.settings);
        case "notTimeline":
          throw new Error(EXPORT_ERRORS.notTimeline);
        case "tooLarge":
          throw new Error(EXPORT_ERRORS.tooLarge);
        case "unreadable":
          throw new Error(EXPORT_ERRORS.unreadable);
        case "noRecords":
          // A bare array is only recognisable as Timeline by its records.
          throw new Error(
            err.format === "classic" && !err.looksLikeTimeline
              ? EXPORT_ERRORS.notTimeline
              : EXPORT_ERRORS.noRecords,
          );
      }
    }
    throw err;
  }
}

