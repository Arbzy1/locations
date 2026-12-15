/**
 * Content Security Policy violation reports. Only the directive and the blocked host are
 * kept: the report also holds page addresses, and this app has dates and places in those.
 */
export type CspViolation = { directive: string; blocked: string };

const KEYWORDS = new Set(["inline", "eval", "wasm-eval", "data", "blob", "self"]);

/** What was blocked, with no path or query. Null for browser extensions, which are not ours. */
function blockedSource(uri: string): string | null {
  if (KEYWORDS.has(uri)) return uri;
  try {
    const url = new URL(uri);
    if (url.protocol === "http:" || url.protocol === "https:") return url.hostname.slice(0, 100);
    return url.protocol.endsWith("-extension:") ? null : url.protocol.slice(0, 20);
  } catch {
    return "other";
  }
}

/** Reads the `application/csp-report` body that browsers send to `report-uri`. */
export function readCspReport(body: unknown): CspViolation | null {
  const report = (body as { "csp-report"?: Record<string, unknown> } | null)?.["csp-report"];
  const directive = report?.["effective-directive"] ?? report?.["violated-directive"];
  if (typeof directive !== "string") return null;
  // Older browsers put the whole directive in violated-directive.
  const name = directive.split(" ")[0];
  if (!/^[a-z-]{3,40}$/.test(name)) return null;
  const blocked = blockedSource(String(report?.["blocked-uri"] ?? ""));
  return blocked ? { directive: name, blocked } : null;
}
