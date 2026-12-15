/**
 * From the bytes of a chosen file to stays and journeys, with an error message a person
 * can act on for every way a file can be wrong. Pure, so the import worker and the tests
 * run the same code.
 */
import { extractTimelineJsonFromZip, isZipMagic } from "./takeout-zip.js";
import {
  countTimelineRecords,
  detectTimelineFormat,
  NoTimelineRecordsError,
  parseTimelineJson,
  type ParsedTimeline,
  type TimelineFormat,
} from "./timeline-parse.js";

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
  let text: string;
  let chosenPath: string | null = null;
  let candidates: string[] = [];
  if (name.toLowerCase().endsWith(".zip") || isZipMagic(bytes)) {
    ({ text, chosenPath, candidates } = await extractTimelineJsonFromZip(bytes));
  } else {
    // TextDecoder drops the byte-order mark some exports start with.
    text = new TextDecoder().decode(bytes);
  }
  if (!text.trim()) throw new Error(EXPORT_ERRORS.empty);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(EXPORT_ERRORS.notJson);
  }
  if (raw && typeof raw === "object" && ("timelineEnabled" in raw || "deviceSettings" in raw)) {
    throw new Error(EXPORT_ERRORS.settings);
  }
  let format: TimelineFormat;
  try {
    format = detectTimelineFormat(raw);
  } catch {
    throw new Error(EXPORT_ERRORS.notTimeline);
  }

  let parsed: ParsedTimeline;
  try {
    parsed = parseTimelineJson(raw);
  } catch (err) {
    if (err instanceof NoTimelineRecordsError) {
      // A bare array is only recognisable as Timeline by its records.
      throw new Error(format === "classic" && !looksLikeTimeline(raw) ? EXPORT_ERRORS.notTimeline : EXPORT_ERRORS.noRecords);
    }
    throw new Error(EXPORT_ERRORS.unreadable);
  }
  return { format, parsedCount: countTimelineRecords(raw), chosenPath, candidates, parsed };
}

function looksLikeTimeline(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((r) => r && typeof r === "object" && "startTime" in r && "endTime" in r);
}
