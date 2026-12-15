import { CounterStore, handleCounter } from "@locations/api/limits/counter";
import { sqliteExec } from "./live";

/** A fake LIMITS namespace: one in-memory counter store per object name. */
export function fakeLimitsNamespace() {
  const stores = new Map<string, CounterStore>();
  let calls = 0;
  const ns = {
    idFromName: (name: string) => name,
    get(name: string) {
      if (!stores.has(name)) stores.set(name, new CounterStore(sqliteExec()));
      return {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => {
          calls += 1;
          return handleCounter(stores.get(name)!, new Request(input, init));
        },
      };
    },
  };
  return { ns: ns as unknown as DurableObjectNamespace, calls: () => calls };
}
