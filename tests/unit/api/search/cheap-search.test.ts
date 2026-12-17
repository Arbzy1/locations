import { describe, expect, it } from "vitest";
import { escapeLikeTerm, isDateLikeTerm } from "@locations/api/services";

describe("escapeLikeTerm", () => {
  it("keeps percent and underscore literal", () => {
    expect(escapeLikeTerm("100%")).toBe("100\\%");
    expect(escapeLikeTerm("a_b")).toBe("a\\_b");
    expect(escapeLikeTerm("park")).toBe("park");
  });
});

describe("isDateLikeTerm", () => {
  it("only date-shaped terms scan day rows", () => {
    expect(isDateLikeTerm("2024")).toBe(true);
    expect(isDateLikeTerm("2024-01")).toBe(true);
    expect(isDateLikeTerm("park")).toBe(false);
    expect(isDateLikeTerm("jan 2024")).toBe(false);
  });
});
