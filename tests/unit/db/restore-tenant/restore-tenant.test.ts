import { describe, expect, it } from "vitest";
import { databaseHost, RESTORED_TABLES } from "../../../../packages/db/src/restore-tenant";
import { TENANT_TABLES } from "@tests/helpers/tenant-tables";

describe("restore one account", () => {
  it("covers every account table except subscriptions, which come from Stripe", () => {
    expect([...RESTORED_TABLES, "subscriptions"].sort()).toEqual([...TENANT_TABLES].sort());
  });

  it("sees the pooled and direct addresses of a branch as the same database", () => {
    expect(databaseHost("postgres://u:p@ep-made-up-1-pooler.eu.aws.neon.tech/db")).toBe("ep-made-up-1.eu.aws.neon.tech");
  });
});
