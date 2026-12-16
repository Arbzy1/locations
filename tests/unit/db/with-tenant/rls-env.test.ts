import { describe, expect, it, vi } from "vitest";
import { rlsTransaction } from "@tests/helpers/rls-env";

describe("rlsTransaction", () => {
  it("strips the prepended SET LOCAL ROLE result in set-role mode so outputs align 1:1 with queries", async () => {
    const transaction = vi.fn(async (queries: unknown[]) => [
      [],
      ...queries.slice(1).map((q) => [{ resultOf: q }]),
    ]);
    const sql = Object.assign(
      vi.fn(async (strings: TemplateStringsArray) => {
        const text = strings.join(" ");
        if (text.includes("rolbypassrls")) return [{ bypass: true }];
        if (text.includes("rolname = 'locations_app'")) return [{ ok: 1 }];
        return [];
      }),
      { transaction },
    );

    const q1 = sql`SELECT set_config('app.cron', 'eligibility', true)`;
    const q2 = sql`SELECT tenant FROM user_settings`;
    const q3 = sql`SELECT count(*)::int AS n FROM visits`;

    const out = await rlsTransaction(sql as never, [q1 as never, q2 as never, q3 as never]);

    expect(transaction).toHaveBeenCalledTimes(1);
    const sent = transaction.mock.calls[0]?.[0] as unknown[];
    expect(sent).toHaveLength(4);
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual([{ resultOf: q2 }]);
    expect(out[2]).toEqual([{ resultOf: q3 }]);
  });
});
