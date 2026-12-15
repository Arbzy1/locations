import { describe, expect, it } from "vitest";
import { applySecurityHeaders } from "@locations/api/security-headers";

describe("applySecurityHeaders", () => {
  it("sets baseline headers and report-only CSP", () => {
    const headers = new Headers();
    applySecurityHeaders(headers, { isProductionHttps: true, noStore: true });
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Permissions-Policy")).toContain("geolocation=(self)");
    expect(headers.get("Content-Security-Policy-Report-Only")).toContain("frame-ancestors 'none'");
    expect(headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(headers.get("Cache-Control")).toBe("no-store, private");
  });

  it("enforces CSP when requested", () => {
    const headers = new Headers();
    applySecurityHeaders(headers, { isProductionHttps: false, noStore: false, enforceCsp: true });
    expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("Content-Security-Policy-Report-Only")).toBeNull();
  });

  it.each([true, false])("blocks style attributes and asks for reports (enforced: %s)", (enforceCsp) => {
    const headers = new Headers();
    applySecurityHeaders(headers, { isProductionHttps: false, noStore: false, enforceCsp });
    const csp = headers.get(enforceCsp ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only") ?? "";
    expect(csp).toContain("style-src-attr 'none'");
    expect(csp).toContain("report-uri /api/csp-report");
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com;");
  });

  it("appends extra tile hosts to img-src and connect-src", () => {
    const headers = new Headers();
    applySecurityHeaders(headers, {
      isProductionHttps: false,
      noStore: false,
      enforceCsp: true,
      extraCspSources: "https://tiles.example.com",
    });
    const csp = headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("https://tiles.example.com");
    expect(csp).toContain("worker-src 'self' blob:");
  });
});
