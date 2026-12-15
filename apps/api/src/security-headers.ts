export type SecurityHeaderOpts = {
  /** Production HTTPS responses get HSTS. */
  isProductionHttps: boolean;
  /** Authenticated API responses must not be shared-cached. */
  noStore: boolean;
  /** Enforce CSP instead of Report-Only. */
  enforceCsp?: boolean;
  /** Extra img-src / connect-src hosts (custom tiles, vector style). */
  extraCspSources?: string;
};

const IMG_SRC =
  "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://server.arcgisonline.com https://*.maptiler.com https://*.mapbox.com";
const CONNECT_SRC =
  "connect-src 'self' https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://server.arcgisonline.com https://*.maptiler.com https://*.mapbox.com https://router.project-osrm.org https://nominatim.openstreetmap.org";

export const CSP_REPORT_PATH = "/api/csp-report";

export function buildCsp(extraCspSources?: string): string {
  const extra = extraCspSources?.trim() ? ` ${extraCspSources.trim()}` : "";
  return [
    "default-src 'self'",
    // Turnstile's widget script and frame (sign-in pages, when configured).
    "script-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    // No style attributes in HTML. <style> tags stay allowed: Radix, Sonner, Motion and the
    // colour moods add them at run time. The first line is for browsers without the other two.
    "style-src 'self' 'unsafe-inline'",
    "style-src-elem 'self' 'unsafe-inline'",
    "style-src-attr 'none'",
    `${IMG_SRC}${extra}`,
    `${CONNECT_SRC}${extra}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");
}

/** Apply baseline security headers onto a Headers object (API or assets). */
export function applySecurityHeaders(headers: Headers, opts: SecurityHeaderOpts): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  );
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("X-Frame-Options", "DENY");
  const csp = buildCsp(opts.extraCspSources);
  if (opts.enforceCsp) {
    headers.set("Content-Security-Policy", csp);
  } else {
    headers.set("Content-Security-Policy-Report-Only", csp);
  }

  if (opts.isProductionHttps) {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  if (opts.noStore) {
    headers.set("Cache-Control", "no-store, private");
  }
}

export function isProductionHttps(authUrl: string, requestUrl: string): boolean {
  return authUrl.startsWith("https://") && requestUrl.startsWith("https://");
}
