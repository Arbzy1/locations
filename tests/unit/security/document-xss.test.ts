import { describe, expect, it } from "vitest";
import { EMAIL_KINDS } from "@locations/api/email/kinds";
import { renderEmail } from "@locations/api/email/templates";
import { METRES_PER_MILE, mileageClaimHtml, mileageReport } from "@locations/brim/shared/mileage.js";
import { HOSTILE_STRINGS } from "@tests/helpers/html-safety";

/** Hostile text must leave the document with exactly the tags it has for ordinary text. */
const tags = (html: string) => html.match(/<[^>]*>?/g)?.map((t) => t.replace(/href="[^"]*"/, "href"));

const claim = (s: string) =>
  mileageClaimHtml(
    mileageReport(
      [{ start: "2025-05-01T08:00:00Z", date: "2025-05-01", distanceMeters: 5 * METRES_PER_MILE, business: true, fromName: s, toName: s, purpose: s }],
      "car",
      2025,
    ),
    { taxYearLabel: "2025/26", vehicle: "car", name: s, registration: s, generatedOn: "1 May 2025", timeOf: () => s },
  );

describe("documents and emails with hostile text", () => {
  it("printable mileage log", () => {
    for (const hostile of HOSTILE_STRINGS) expect(tags(claim(hostile)), hostile.slice(0, 60)).toEqual(tags(claim("Office")));
  });

  it.each(EMAIL_KINDS)("email: %s", (kind) => {
    const build = (s: string) =>
      renderEmail(kind, { url: s, otp: s, siteUrl: s, monthLabel: s, distanceLabel: s, visitCount: 1, activityCount: 1, daysTracked: 1 }).html;
    for (const hostile of HOSTILE_STRINGS) expect(tags(build(hostile)), hostile.slice(0, 60)).toEqual(tags(build("plain")));
  });
});
