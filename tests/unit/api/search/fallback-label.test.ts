import { describe, expect, it } from "vitest";
import { searchFallbackLabel } from "@locations/api/services";

describe("searchFallbackLabel", () => {
  it("keeps a readable region name", () => {
    expect(searchFallbackLabel("Sample Town", "Unknown")).toBe("Sample Town");
  });

  it("uses the stay type for a place with no name", () => {
    expect(searchFallbackLabel("g:abc123", "Home")).toBe("Home");
    expect(searchFallbackLabel("c:51.5_-0.1", "TYPE_HOME")).toBe("Home");
    expect(searchFallbackLabel("g:abc123", "Train Station")).toBe("Train station");
  });

  it("never shows a raw place id", () => {
    expect(searchFallbackLabel("g:abc123", "Unknown")).toBe("Unnamed place");
    expect(searchFallbackLabel("g:abc123", null)).toBe("Unnamed place");
  });
});
