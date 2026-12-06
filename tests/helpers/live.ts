import { DatabaseSync } from "node:sqlite";
import { LiveStore, type SqlExec, type SqlValue } from "@locations/api/live/store";
import { handleLiveBuffer } from "@locations/api/live/buffer";

/** A LiveStore on an in-memory node:sqlite database, standing in for a Durable Object. */
export function sqliteExec(): SqlExec {
  const db = new DatabaseSync(":memory:");
  return (query: string, ...params: SqlValue[]) =>
    db.prepare(query).all(...params) as Record<string, SqlValue>[];
}

export function memoryLiveStore(): LiveStore {
  return new LiveStore(sqliteExec());
}

/** A fake LIVE namespace: one in-memory store per name, ids as 64-hex strings. */
export function fakeLiveNamespace() {
  const stores = new Map<string, LiveStore>();
  const hex = (name: string) => [...name].reduce((h, ch) => ((h * 31 + ch.charCodeAt(0)) >>> 0), 7).toString(16).padStart(8, "0").repeat(8);
  const byId = new Map<string, string>();
  const ns = {
    idFromName(name: string) {
      const id = hex(name);
      byId.set(id, name);
      return { toString: () => id, name };
    },
    idFromString(id: string) {
      if (!/^[0-9a-f]{64}$/.test(id)) throw new TypeError("Invalid Durable Object ID");
      return { toString: () => id };
    },
    get(id: { toString(): string }) {
      const key = id.toString();
      if (!stores.has(key)) stores.set(key, memoryLiveStore());
      const store = stores.get(key)!;
      return {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => handleLiveBuffer(store, new Request(input, init)),
      };
    },
  };
  return { ns, stores, storeFor: (name: string) => stores.get(hex(name)) };
}
