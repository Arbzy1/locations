import { describe, expect, it } from "vitest";
import { readCspReport } from "@locations/api/csp-report";

const report = (fields: Record<string, unknown>) => ({ "csp-report": fields });

describe("readCspReport", () => {
  it("keeps only the directive and the blocked host", () => {
    const violation = readCspReport(
      report({
        "document-uri": "https://app.example/day/2024-01-01?place=secret",
        "effective-directive": "img-src",
        "blocked-uri": "https://tiles.example.com/10.12345/20.12345.png?key=abc",
        "script-sample": "secret",
      }),
    );
    expect(violation).toEqual({ directive: "img-src", blocked: "tiles.example.com" });
  });

  it.each([
    ["inline", "inline"],
    ["data", "data"],
    ["blob:https://app.example/1", "blob:"],
    ["", "other"],
    ["not a url 10.12345", "other"],
  ])("reduces blocked-uri %j to %j", (uri, blocked) => {
    expect(readCspReport(report({ "effective-directive": "style-src-attr", "blocked-uri": uri }))?.blocked).toBe(blocked);
  });

  it("reads the directive name from older browsers", () => {
    const old = report({ "violated-directive": "script-src 'self' https://a.example", "blocked-uri": "eval" });
    expect(readCspReport(old)).toEqual({ directive: "script-src", blocked: "eval" });
  });

  it("ignores browser extensions and anything that is not a report", () => {
    expect(readCspReport(report({ "effective-directive": "img-src", "blocked-uri": "chrome-extension://abc/x.png" }))).toBeNull();
    for (const body of [null, 1, "x", {}, [], report({}), report({ "effective-directive": "<b>hi</b>" })]) {
      expect(readCspReport(body)).toBeNull();
    }
  });
});
