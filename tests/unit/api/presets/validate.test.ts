import { describe, expect, it } from "vitest";
import { parseFilterPresetInput } from "../../../../apps/api/src/services";

describe("parseFilterPresetInput", () => {
  it("normalises whitespace and accepts app paths with query filters", () => {
    expect(
      parseFilterPresetInput({
        name: "  Work   trips ",
        path: "/hotspots?from=2024-01-01&to=2024-12-31&fav=1",
      }),
    ).toEqual({
      ok: true,
      value: { name: "Work trips", path: "/hotspots?from=2024-01-01&to=2024-12-31&fav=1" },
    });
  });

  it("rejects missing names, non-app paths, protocol-relative paths and backslashes", () => {
    expect(parseFilterPresetInput(null)).toMatchObject({ ok: false });
    expect(parseFilterPresetInput({ name: "   ", path: "/hotspots" })).toMatchObject({ ok: false });
    expect(parseFilterPresetInput({ name: "x", path: "https://example.com" })).toMatchObject({ ok: false });
    expect(parseFilterPresetInput({ name: "x", path: "//evil.example/hotspots" })).toMatchObject({ ok: false });
    expect(parseFilterPresetInput({ name: "x", path: "/hotspots\\evil" })).toMatchObject({ ok: false });
    expect(parseFilterPresetInput({ name: "x", path: "/" + "a".repeat(2001) })).toMatchObject({ ok: false });
  });

  it("caps stored view names at 40 characters", () => {
    const parsed = parseFilterPresetInput({ name: "a".repeat(80), path: "/hotspots" });
    expect(parsed.ok && parsed.value.name.length).toBe(40);
  });
});
