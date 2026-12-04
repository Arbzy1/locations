import { describe, expect, it } from "vitest";
import { cleanGoogleName } from "@locations/api/place-name";

describe("cleanGoogleName", () => {
  it("drops Google's how-we-know-it prefixes", () => {
    expect(cleanGoogleName("Aliased Location, Mill Lane")).toBe("Mill Lane");
    expect(cleanGoogleName("Searched Address, 12 High Street")).toBe("12 High Street");
    expect(cleanGoogleName("aliased location ,Mill Lane")).toBe("Mill Lane");
  });

  it("leaves ordinary names alone and handles empties", () => {
    expect(cleanGoogleName("Townsville Library")).toBe("Townsville Library");
    expect(cleanGoogleName("  ")).toBeNull();
    expect(cleanGoogleName(null)).toBeNull();
    expect(cleanGoogleName("Aliased Location, ")).toBe("Aliased Location,");
  });
});
