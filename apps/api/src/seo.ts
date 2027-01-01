/**
 * Per-page head metadata, robots.txt and sitemap.xml, made per request so
 * staging and previews are never indexed and every public page gets its own
 * title, description, canonical and share tags even though the web app is a
 * single-page app served from one index.html.
 *
 * PAGE_META is the one table: PUBLIC_PATHS and the sitemap derive from it,
 * and a unit test keeps the guide entries in step with
 * apps/web/src/content/guide-list.ts and the paths in step with the router
 * in apps/web/src/App.tsx.
 */
export interface PageMeta {
  /** Page name without the site suffix; the full title adds the suffix. */
  title: string;
  description: string;
  /** og:type; defaults to "website". Guides use "article". */
  type?: "website" | "article";
  /** JSON-LD @type to emit, when the page has one. */
  jsonLdType?: "Article" | "WebApplication";
}

const HOME: PageMeta = {
  title: "Locations - Private Map Journal",
  description:
    "Private Google Timeline explorer: heatmaps, day views, trips, and insights from your own location history.",
  jsonLdType: "WebApplication",
};

/** Guide titles and descriptions mirror guide-list.ts; a unit test checks. */
const GUIDES: Record<string, PageMeta> = {
  "view-google-timeline-on-computer": {
    title: "How to view your Google Maps Timeline on a computer",
    description:
      "Google removed Timeline from the web. Export it from your phone and see every place and journey on a big screen, with nothing uploaded.",
    type: "article",
    jsonLdType: "Article",
  },
  "export-google-timeline-android": {
    title: "How to export your Google Timeline on Android",
    description:
      "Step by step: save your Timeline history from an Android phone as a file you can keep and open on a computer.",
    type: "article",
    jsonLdType: "Article",
  },
  "export-google-timeline-iphone": {
    title: "How to export your Google Timeline on iPhone",
    description: "Step by step: save your Timeline from Google Maps on an iPhone or iPad to the Files app.",
    type: "article",
    jsonLdType: "Article",
  },
  "google-timeline-deleted": {
    title: "Google Timeline deleted or missing? What you can do",
    description: "Why Timeline history disappears, how to check for a backup, and how to stop it happening again.",
    type: "article",
    jsonLdType: "Article",
  },
  "timeline-json-explained": {
    title: "What's in Google's Timeline.json and Records.json files",
    description: "The Timeline export formats explained: visits, journeys, raw points, and which file to keep.",
    type: "article",
    jsonLdType: "Article",
  },
  "hmrc-mileage-from-google-timeline": {
    title: "Business mileage for HMRC from your Google Timeline",
    description:
      "Rebuild last tax year's business journeys from your Timeline for a Self Assessment claim at HMRC's mileage rates.",
    type: "article",
    jsonLdType: "Article",
  },
};

export const GUIDE_SLUGS = Object.keys(GUIDES);

export const PAGE_META: Record<string, PageMeta> = {
  "/": HOME,
  "/view": {
    title: "View your Google Timeline on a computer",
    description:
      "Open a Google Timeline export in your browser and see your places and journeys on a map. The file never leaves your device.",
  },
  "/guides": {
    title: "Google Timeline guides",
    description: "How to export, view, keep and use your Google Maps Timeline history.",
  },
  ...Object.fromEntries(Object.entries(GUIDES).map(([slug, meta]) => [`/guides/${slug}`, meta])),
  "/timeline-guide": {
    title: "Google Timeline export guide",
    description: "How to export your Google Timeline from your phone so you can import it into Locations.",
  },
  "/pricing": {
    title: "Pricing",
    description: "Locations pricing: a private map journal for your Google Timeline history.",
  },
  "/status": {
    title: "Status",
    description: "Live status of Locations and the services it depends on.",
  },
  "/changelog": {
    title: "Changelog",
    description: "What changed in Locations, release by release.",
  },
  "/privacy": {
    title: "Privacy Policy",
    description: "How Locations handles your location history and personal data.",
  },
  "/terms": {
    title: "Terms of Service",
    description: "The terms for using Locations.",
  },
  "/cookies": {
    title: "Cookies and browser storage",
    description: "The cookies and browser storage Locations uses, and your choices.",
  },
  "/dpa": {
    title: "Data Processing Agreement",
    description: "Data processing terms for Locations.",
  },
  "/accessibility": {
    title: "Accessibility statement",
    description: "How accessible Locations is, and how to report a problem.",
  },
  "/subprocessors": {
    title: "Service providers",
    description: "The service providers Locations uses to run the site.",
  },
  "/impressum": {
    title: "Operator details",
    description: "Who operates Locations and how to contact them.",
  },
};

export const PUBLIC_PATHS = Object.keys(PAGE_META);

/** Full document title for a page, with the site suffix; home keeps its own. */
export function fullTitle(meta: PageMeta): string {
  return meta === HOME ? HOME.title : `${meta.title} \u00b7 Locations`;
}

/** Metadata for a public path, or null for authed/auth/unknown paths. */
export function metaForPath(pathname: string): PageMeta | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return PAGE_META[path] ?? null;
}

/** Only the production host is indexed: not staging, previews or local hosts. */
export function isIndexableHost(host: string): boolean {
  const h = host.toLowerCase().split(":")[0];
  if (h === "localhost" || h.endsWith(".localhost") || /^[\d.]+$/.test(h) || h === "[::1]") return false;
  if (/(^|[.-])(staging|preview|dev|test)([.-]|$)/.test(h)) return false;
  if (h.endsWith(".workers.dev")) return false;
  return true;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Extra head tags for a public page (canonical, Open Graph, Twitter card,
 * JSON-LD). Title, description and robots already exist in index.html and
 * are rewritten in place by rewritePageHead. og:image is omitted until the
 * brand asset from issue #130 exists.
 */
export function headTagsHtml(meta: PageMeta, canonicalUrl: string): string {
  const title = escapeHtml(fullTitle(meta));
  const description = escapeHtml(meta.description);
  const url = escapeHtml(canonicalUrl);
  const tags = [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:type" content="${meta.type ?? "website"}" />`,
    `<meta property="og:site_name" content="Locations" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
  ];
  if (meta.jsonLdType) {
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": meta.jsonLdType,
      name: fullTitle(meta),
      headline: meta.title,
      description: meta.description,
      url: canonicalUrl,
      ...(meta.jsonLdType === "WebApplication"
        ? { applicationCategory: "TravelApplication", operatingSystem: "Web" }
        : { publisher: { "@type": "Organization", name: "Locations" } }),
    };
    // Escape "<" so the JSON can never close the script element early.
    tags.push(
      `<script type="application/ld+json">${JSON.stringify(jsonLd).replaceAll("<", "\\u003c")}</script>`,
    );
  }
  return tags.join("\n    ");
}

/**
 * Rewrite the served index.html head for this path with HTMLRewriter.
 * Public pages get their own title/description/canonical/share tags;
 * non-indexable hosts and non-public (authed/auth) paths get noindex.
 * Outside the Workers runtime (no HTMLRewriter) the response is returned
 * unchanged, which keeps unit tests and local tooling simple.
 */
export function rewritePageHead(response: Response, url: URL): Response {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html") || typeof HTMLRewriter === "undefined") return response;
  const meta = metaForPath(url.pathname);
  const indexable = isIndexableHost(url.host) && meta !== null;
  const robots = indexable ? "index, follow" : "noindex, nofollow";
  const rewriter = new HTMLRewriter()
    .on('meta[name="robots"]', {
      element(el) {
        el.setAttribute("content", robots);
      },
    })
    .on("head", {
      element(el) {
        if (meta) {
          const canonical = `${url.origin}${url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "")}`;
          el.append(`\n    ${headTagsHtml(meta, canonical)}\n  `, { html: true });
        }
      },
    });
  if (meta) {
    rewriter
      .on("title", {
        element(el) {
          el.setInnerContent(fullTitle(meta));
        },
      })
      .on('meta[name="description"]', {
        element(el) {
          el.setAttribute("content", meta.description);
        },
      });
  }
  return rewriter.transform(response);
}

export function robotsTxt(origin: string, indexable: boolean): string {
  if (!indexable) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
}

export function sitemapXml(origin: string, lastmod: string = new Date().toISOString().slice(0, 10)): string {
  const urls = PUBLIC_PATHS.map(
    (p) => `  <url><loc>${origin}${p}</loc><lastmod>${lastmod}</lastmod></url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** A response for /robots.txt or /sitemap.xml, or null for any other path. */
export function seoResponse(url: URL): Response | null {
  const indexable = isIndexableHost(url.host);
  const headers = { "Cache-Control": "public, max-age=3600" };
  if (url.pathname === "/robots.txt") {
    return new Response(robotsTxt(url.origin, indexable), {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (url.pathname === "/sitemap.xml") {
    if (!indexable) return new Response("Not found", { status: 404 });
    return new Response(sitemapXml(url.origin), {
      headers: { ...headers, "Content-Type": "application/xml; charset=utf-8" },
    });
  }
  return null;
}
