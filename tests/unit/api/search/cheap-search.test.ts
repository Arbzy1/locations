import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { visits } from "@locations/db";
import {
  escapeLikeTerm,
  isDateLikeTerm,
  paddedLikePattern,
  paddedSearchExpression,
} from "@locations/api/services";

describe("escapeLikeTerm", () => {
  it("keeps percent and underscore literal", () => {
    expect(escapeLikeTerm("100%")).toBe("100\\%");
    expect(escapeLikeTerm("a_b")).toBe("a\\_b");
    expect(escapeLikeTerm("park")).toBe("park");
  });
});

describe("paddedLikePattern", () => {
  it("spaces characters so two-character terms have trigrams", () => {
    expect(paddedLikePattern("ho")).toBe("%h o %");
    expect(paddedLikePattern("Park")).toBe("%p a r k %");
  });

  it("keeps LIKE wildcards and backslashes literal", () => {
    expect(paddedLikePattern("100%")).toBe("%1 0 0 \\% %");
    expect(paddedLikePattern("a_b")).toBe("%a \\_ b %");
    expect(paddedLikePattern("a\\b")).toBe("%a \\\\ b %");
  });
});

describe("paddedSearchExpression", () => {
  it("compiles to the same expression used by the trigram index", () => {
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(paddedSearchExpression(visits.cluster)).sql).toBe(
      "regexp_replace(lower(\"visits\".\"cluster\"), '(.)', '\\1 ', 'g')",
    );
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
