import { describe, expect, it } from "vitest";
import { GUIDE_SLUGS, isIndexableHost, robotsTxt, seoResponse, sitemapXml } from "../../../../apps/api/src/seo";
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
