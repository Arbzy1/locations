import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GUIDE_SLUGS,
  PAGE_META,
  PUBLIC_PATHS,
  fullTitle,
  headTagsHtml,
  isIndexableHost,
  metaForPath,
  robotsTxt,
  seoResponse,
  sitemapXml,
} from "../../../../apps/api/src/seo";
import { GUIDES } from "../../../../apps/web/src/content/guide-list";

describe("robots and sitemap", () => {
  it("lists every guide the web app has", () => {
    expect(GUIDE_SLUGS).toEqual(GUIDES.map((g) => g.slug));
  });

  it("indexes only the production host", () => {
    expect(isIndexableHost("locations.example.com")).toBe(true);
    for (const h of ["locations-staging.example.com", "staging.example.com", "localhost:5173", "127.0.0.1:8787", "x.workers.dev", "preview.example.com"]) {
      expect(isIndexableHost(h)).toBe(false);
    }
  });

  it("blocks crawlers on staging and offers the sitemap in production", () => {
    expect(robotsTxt("https://a.test", false)).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsTxt("https://locations.example.com", true)).toContain("Sitemap: https://locations.example.com/sitemap.xml");
    expect(sitemapXml("https://locations.example.com")).toContain("<loc>https://locations.example.com/guides/google-timeline-deleted</loc>");
  });

  it("answers only its own two paths, and no sitemap off production", async () => {
    expect(seoResponse(new URL("https://locations.example.com/view"))).toBeNull();
    expect(seoResponse(new URL("https://locations-staging.example.com/sitemap.xml"))?.status).toBe(404);
    const robots = seoResponse(new URL("https://locations-staging.example.com/robots.txt"));
    expect(await robots?.text()).toContain("Disallow: /");
  });
});

describe("per-page metadata", () => {
  it("gives every public path a unique title and description", () => {
    const titles = PUBLIC_PATHS.map((p) => fullTitle(PAGE_META[p]));
    const descriptions = PUBLIC_PATHS.map((p) => PAGE_META[p].description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const p of PUBLIC_PATHS) {
      expect(PAGE_META[p].title.length).toBeGreaterThan(2);
      expect(PAGE_META[p].description.length).toBeGreaterThan(20);
    }
  });

  it("keeps guide metadata in step with the web app guide list", () => {
    for (const guide of GUIDES) {
      const meta = metaForPath(`/guides/${guide.slug}`);
      expect(meta?.title).toBe(guide.title);
      expect(meta?.description).toBe(guide.description);
      expect(meta?.jsonLdType).toBe("Article");
    }
  });

  it("covers every public route in the router, and no authed or auth route", () => {
    const app = readFileSync(resolve(process.cwd(), "apps/web/src/App.tsx"), "utf8");
    const routes = [...app.matchAll(/<Route path="(\/[^"]*)"/g)].map((m) => m[1]);
    const authOnly = new Set(["/login", "/signup", "/forgot", "/reset-password", "/*"]);
    for (const route of routes) {
      if (authOnly.has(route)) {
        expect(metaForPath(route)).toBeNull();
      } else if (route === "/guides/:slug") {
        for (const slug of GUIDE_SLUGS) expect(metaForPath(`/guides/${slug}`)).not.toBeNull();
      } else {
        expect(metaForPath(route), route).not.toBeNull();
      }
    }
    expect(metaForPath("/")).not.toBeNull();
    expect(metaForPath("/hotspots")).toBeNull();
    expect(metaForPath("/guides/not-a-guide")).toBeNull();
    expect(metaForPath("/pricing/")?.title).toBe("Pricing");
  });

  it("builds canonical, Open Graph, Twitter and JSON-LD tags", () => {
    const guide = metaForPath("/guides/timeline-json-explained")!;
    const tags = headTagsHtml(guide, "https://locations.example.com/guides/timeline-json-explained");
    expect(tags).toContain('<link rel="canonical" href="https://locations.example.com/guides/timeline-json-explained" />');
    expect(tags).toContain('property="og:title"');
    expect(tags).toContain('property="og:description"');
    expect(tags).toContain('property="og:url"');
    expect(tags).toContain('property="og:type" content="article"');
    expect(tags).toContain('name="twitter:card" content="summary"');
    expect(tags).toContain('"@type":"Article"');
    expect(tags).not.toContain("og:image");

    const home = headTagsHtml(metaForPath("/")!, "https://locations.example.com/");
    expect(home).toContain('"@type":"WebApplication"');
    expect(fullTitle(metaForPath("/")!)).toBe("Locations - Private Map Journal");
    expect(fullTitle(metaForPath("/pricing")!)).toContain("Pricing");
  });

  it("sitemap has lastmod and every public page", () => {
    const xml = sitemapXml("https://locations.example.com", "2026-12-15");
    for (const p of PUBLIC_PATHS) {
      expect(xml).toContain(`<loc>https://locations.example.com${p}</loc><lastmod>2026-12-15</lastmod>`);
    }
    for (const p of ["/status", "/accessibility", "/cookies", "/dpa", "/subprocessors"]) {
      expect(PUBLIC_PATHS).toContain(p);
    }
  });
});
