import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const schema = readFileSync(resolve(root, "packages/db/src/schema.ts"), "utf8");
const migration = readFileSync(resolve(root, "packages/db/drizzle/0030_search_trgm.sql"), "utf8");

describe("search trigram migration", () => {
  it("creates pg_trgm before the GIN indexes", () => {
    expect(migration.indexOf("CREATE EXTENSION IF NOT EXISTS pg_trgm")).toBeGreaterThanOrEqual(0);
    expect(migration.indexOf("CREATE EXTENSION")).toBeLessThan(
      migration.indexOf("CREATE INDEX IF NOT EXISTS"),
    );
  });

  it("indexes the same padded expressions declared in the schema", () => {
    for (const column of ["cluster", "semantic_type", "google_name"]) {
      expect(migration).toContain(
        `regexp_replace(lower("${column}"), '(.)', '\\1 ', 'g')`,
      );
    }
    expect(migration).toContain(`"place_labels_label_trgm_idx"`);
    expect(migration).toContain(`regexp_replace(lower("label"), '(.)', '\\1 ', 'g')`);
    for (const name of [
      "visits_cluster_trgm_idx",
      "visits_semantic_type_trgm_idx",
      "visits_google_name_trgm_idx",
      "place_labels_label_trgm_idx",
    ]) {
      expect(schema).toContain(name);
      expect(migration).toContain(name);
    }
  });
});
