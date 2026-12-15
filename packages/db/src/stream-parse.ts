/**
 * Streaming Timeline JSON parse (issue #104).
 *
 * The old path held a whole export three times over: file bytes, decoded
 * text, and the JSON.parse tree. A multi-year Records.json can exceed the
 * maximum JavaScript string size and fail on a phone or small laptop.
 *
 * This scanner walks the text in chunks and hands over one array element
 * at a time (one semantic segment, location fix, edit, legacy object or
 * classic record), so peak memory is the largest single element plus the
 * parsed drafts, not the file. It understands the same shapes as
 * detectTimelineFormat: a bare array, or an object holding
 * semanticSegments / timelineEdits / locations / timelineObjects. Other
 * top-level values are skipped without being retained. If an export ever
 * held two known arrays, the first in the file wins (real exports hold
 * one); the whole-document parser preferred semanticSegments.
 */
import {
  NoTimelineRecordsError,
  TimelineElementParser,
  type ParsedTimeline,
  type TimelineFormat,
} from "./timeline-parse.js";

export type TimelineStreamErrorKind =
  | "empty"
  | "notJson"
  | "settings"
  | "notTimeline"
  | "noRecords"
  | "unreadable"
  | "tooLarge";

export class TimelineStreamError extends Error {
  readonly kind: TimelineStreamErrorKind;
  readonly format?: TimelineFormat;
  readonly looksLikeTimeline: boolean;
  constructor(kind: TimelineStreamErrorKind, format?: TimelineFormat, looksLikeTimeline = false) {
    super(kind);
    this.kind = kind;
    this.format = format;
    this.looksLikeTimeline = looksLikeTimeline;
  }
}

const KNOWN_KEYS: Record<string, TimelineFormat> = {
  semanticSegments: "semantic",
  timelineEdits: "edits",
  locations: "records",
  timelineObjects: "legacy",
};

/** One element bigger than this is not a Timeline record; it is a wrong file. */
export const MAX_ELEMENT_CHARS = 64 * 1024 * 1024;

type State =
  | "start"
  | "object-key"
  | "object-colon"
  | "object-value"
  | "skip-value"
  | "elements"
  | "done";

export type StreamParseResult = {
  format: TimelineFormat;
  parsedCount: number;
  parsed: ParsedTimeline;
};

export async function parseTimelineStream(
  chunks: AsyncIterable<string>,
  opts: {
    onProgress?: (elements: number, bytes: number) => void;
    maxElementChars?: number;
  } = {},
): Promise<StreamParseResult> {
  const maxElement = opts.maxElementChars ?? MAX_ELEMENT_CHARS;
  let state: State = "start";
  let sawAnything = false;
  let sawSettings = false;
  let parser: TimelineElementParser | null = null;
  let bytes = 0;

  // Object-seek state.
  let keyParts: string[] = [];
  let currentKey: string | null = null;
  let inString = false;
  let escapeNext = false;
  let skipDepth = 0;
  let skipStarted = false;

  // Element capture state.
  let elementParts: string[] = [];
  let elementChars = 0;
  let elementDepth = 0;
  let elementStarted = false;

  const fail = (kind: TimelineStreamErrorKind): never => {
    throw new TimelineStreamError(kind, parser?.format, parser?.looksLikeTimeline ?? false);
  };

  const closeArray = () => {
    if (parser && parser.format !== "classic") {
      // Back inside the outer object: skip any remaining keys/values.
      state = "skip-value";
      skipDepth = 0;
      skipStarted = true;
    } else {
      state = "done";
    }
  };

  const finishElement = () => {
    const text = elementParts.join("").trim();
    elementParts = [];
    elementChars = 0;
    elementStarted = false;
    elementDepth = 0;
    if (!text) return;
    let element: unknown;
    try {
      element = JSON.parse(text);
    } catch {
      fail("notJson");
    }
    try {
      parser!.add(element);
    } catch {
      fail("unreadable");
    }
    if (parser!.count % 10000 === 0) opts.onProgress?.(parser!.count, bytes);
  };

  for await (const chunk of chunks) {
    bytes += chunk.length;
    // Resume a capture that spans the chunk boundary.
    let segStart =
      (state === "elements" && elementStarted) || (state === "object-key" && inString) ? 0 : -1;
    const flushSeg = (end: number) => {
      if (segStart >= 0 && end > segStart) {
        const seg = chunk.slice(segStart, end);
        if (state === "elements") {
          elementParts.push(seg);
          elementChars += seg.length;
          if (elementChars > maxElement) fail("tooLarge");
        } else {
          keyParts.push(seg);
        }
      }
      segStart = -1;
    };

    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];

      if (inString) {
        if (escapeNext) escapeNext = false;
        else if (c === "\\") escapeNext = true;
        else if (c === '"') {
          inString = false;
          if (state === "object-key") {
            flushSeg(i + 1);
            try {
              currentKey = JSON.parse(keyParts.join("")) as string;
            } catch {
              fail("notJson");
            }
            keyParts = [];
            if (currentKey === "timelineEnabled" || currentKey === "deviceSettings") {
              sawSettings = true;
            }
            state = "object-colon";
          }
        }
        continue;
      }

      switch (state) {
        case "start": {
          if (c === "\uFEFF" || c === " " || c === "\n" || c === "\r" || c === "\t") break;
          sawAnything = true;
          if (c === "[") {
            parser = new TimelineElementParser("classic");
            state = "elements";
          } else if (c === "{") {
            state = "object-key";
          } else if ('0123456789-tfn"'.includes(c)) {
            fail("notTimeline");
          } else {
            fail("notJson");
          }
          break;
        }
        case "object-key": {
          if (c === '"') {
            inString = true;
            segStart = i;
          } else if (c === "}") {
            state = "done";
          } else if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t" && c !== ",") {
            fail("notJson");
          }
          break;
        }
        case "object-colon": {
          if (c === ":") state = "object-value";
          else if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t") fail("notJson");
          break;
        }
        case "object-value": {
          if (c === " " || c === "\n" || c === "\r" || c === "\t") break;
          const format = currentKey ? KNOWN_KEYS[currentKey] : undefined;
          if (format && c === "[" && !parser) {
            parser = new TimelineElementParser(format);
            state = "elements";
          } else {
            state = "skip-value";
            skipDepth = 0;
            skipStarted = false;
            i -= 1; // reprocess this char as the start of the skipped value
          }
          break;
        }
        case "skip-value": {
          if (!skipStarted) {
            if (c === " " || c === "\n" || c === "\r" || c === "\t") break;
            skipStarted = true;
            if (c === '"') inString = true;
            else if (c === "{" || c === "[") skipDepth = 1;
            // primitives fall through to the delimiter checks below
            break;
          }
          if (c === '"') {
            inString = true;
          } else if (c === "{" || c === "[") {
            skipDepth += 1;
          } else if (c === "}" || c === "]") {
            if (skipDepth === 0) {
              if (c === "}") state = "done";
              else fail("notJson");
            } else {
              skipDepth -= 1;
              if (skipDepth === 0) state = "object-key";
            }
          } else if (c === "," && skipDepth === 0) {
            state = "object-key";
          }
          break;
        }
        case "elements": {
          if (!elementStarted) {
            if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === ",") break;
            if (c === "]") {
              closeArray();
              break;
            }
            elementStarted = true;
            elementDepth = 0;
            segStart = i;
            if (c === '"') inString = true;
            else if (c === "{" || c === "[") elementDepth = 1;
            break;
          }
          if (c === '"') {
            inString = true;
          } else if (c === "{" || c === "[") {
            elementDepth += 1;
          } else if (c === "}" || c === "]") {
            if (elementDepth === 0) {
              if (c === "]") {
                flushSeg(i);
                finishElement();
                closeArray();
              } else {
                fail("notJson");
              }
            } else {
              elementDepth -= 1;
            }
          } else if (c === "," && elementDepth === 0) {
            flushSeg(i);
            finishElement();
          }
          break;
        }
        case "done": {
          if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t") fail("notJson");
          break;
        }
      }
    }
    // Keep any in-progress capture segment for the next chunk.
    if (segStart >= 0) flushSeg(chunk.length);
  }

  if (!sawAnything) fail("empty");
  if (state === "start") fail("empty");
  if (!parser) {
    if (state !== "done") fail("notJson");
    fail(sawSettings ? "settings" : "notTimeline");
  }
  if (state !== "done") fail("notJson");
  opts.onProgress?.(parser!.count, bytes);
  try {
    const parsed = parser!.finish();
    return { format: parser!.format, parsedCount: parser!.count, parsed };
  } catch (err) {
    if (err instanceof NoTimelineRecordsError) {
      throw new TimelineStreamError("noRecords", parser!.format, parser!.looksLikeTimeline);
    }
    throw err;
  }
}
