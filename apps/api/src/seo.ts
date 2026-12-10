/**
 * robots.txt and sitemap.xml, made per request so staging and previews are never
 * indexed and the sitemap always names the host it is served from.
 */
/** The web app's guides (apps/web/src/content/guide-list.ts); a unit test keeps them in step. */
export const GUIDE_SLUGS = [
  "view-google-timeline-on-computer",
  "export-google-timeline-android",
  "export-google-timeline-iphone",
  "google-timeline-deleted",
  "timeline-json-explained",
  "hmrc-mileage-from-google-timeline",
];

export const PUBLIC_PATHS = [
  "/",
  "/view",
  "/guides",
  ...GUIDE_SLUGS.map((slug) => `/guides/${slug}`),
  "/timeline-guide",
  "/pricing",
  "/changelog",
  "/privacy",
  "/terms",
];

/** Only the production host is indexed: not staging, previews or local hosts. */
export function isIndexableHost(host: string): boolean {
  const h = host.toLowerCase().split(":")[0];
  if (h === "localhost" || h.endsWith(".localhost") || /^[\d.]+$/.test(h) || h === "[::1]") return false;
  if (/(^|[.-])(staging|preview|dev|test)([.-]|$)/.test(h)) return false;
  if (h.endsWith(".workers.dev")) return false;
  return true;
}

export function robotsTxt(origin: string, indexable: boolean): string {
  if (!indexable) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
}

export function sitemapXml(origin: string): string {
  const urls = PUBLIC_PATHS.map((p) => `  <url><loc>${origin}${p}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** A response for /robots.txt or /sitemap.xml, or null for any other path. */
export function seoResponse(url: URL): Response | null {
  const indexable = isIndexableHost(url.host);
  const headers = { "Cache-Control": "public, max-age=3600" };
  if (url.pathname === "/robots.txt") {
    return new Response(robotsTxt(url.origin, indexable), { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (url.pathname === "/sitemap.xml") {
    if (!indexable) return new Response("Not found", { status: 404 });
    return new Response(sitemapXml(url.origin), { headers: { ...headers, "Content-Type": "application/xml; charset=utf-8" } });
  }
  return null;
}
