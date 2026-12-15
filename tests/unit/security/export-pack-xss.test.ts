import { describe, expect, it } from "vitest";
import { buildExportReadmeHtml, escapeHtml } from "@locations/api/export-pack";
import { HOSTILE_STRINGS } from "@tests/helpers/html-safety";

describe("export pack XSS escape", () => {
  it("escapes source labels in the HTML summary", () => {
    expect(escapeHtml(`<img onerror="alert(1)">`)).toContain("&lt;img");
    const html = buildExportReadmeHtml({
      tenant: "user-a",
      exportedAt: "2026-08-15T00:00:00.000Z",
      overview: {
        total_visits: 1,
        total_activities: 0,
        date_range: ["2024-01-01", "2024-01-01"] as [string, string],
        days_with_data: 1,
        unique_places: 1,
      },
      sources: [{ id: "s1", label: `<script>alert(1)</script>`, visitCount: 1, activityCount: 0 }],
      settings: { distanceUnit: "mi" },
      labels: [],
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("adds no tags for any hostile label", () => {
    const build = (label: string) =>
      buildExportReadmeHtml({
        tenant: label,
        exportedAt: label,
        overview: { total_visits: 1, total_activities: 0, date_range: [label, label], days_with_data: 1, unique_places: 1 },
        sources: [{ id: "s1", label, visitCount: 1, activityCount: 0 }],
        settings: { distanceUnit: "mi" },
        labels: [],
      });
    const tags = (html: string) => html.match(/<[^>]*>?/g);
    const plain = tags(build("Phone"));
    for (const hostile of HOSTILE_STRINGS) expect(tags(build(hostile)), hostile.slice(0, 60)).toEqual(plain);
  });
});
