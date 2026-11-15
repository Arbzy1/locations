import { haversineM } from "./geo.js";

/**
 * How close two places have to be before we suggest they are one.
 * A stay's key is Google's place id, or the position snapped to about 100 m.
 * One house often lands on two of those cells (about 110 m apart, 160 m on a
 * diagonal) and on a Google place id beside them. 180 m covers that neighbourhood.
 * This only suggests a merge. A shop next door stays separate until you confirm.
 */
export const PLACE_MERGE_NEAR_M = 180;

export type MergeCandidate = { key: string; lat: number; lon: number };

/** Follow member to the place it counts as. A cycle returns the key you started with. */
export function canonicalPlaceKey(key: string, intoByMember: ReadonlyMap<string, string>): string {
  let current = key;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const next = intoByMember.get(current);
    if (!next || next === current) return current;
    current = next;
  }
  return key;
}

/**
 * Groups of places that sit within `nearM` of each other. Neighbours link, so three
 * cells of one house become one group. A place on its own is left out. Order inside
 * a group follows `places` (pass the busiest first and it stays the one to keep).
 */
export function suggestPlaceMerges(places: MergeCandidate[], nearM = PLACE_MERGE_NEAR_M): string[][] {
  const n = places.length;
  const parent = places.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    let cursor = i;
    while (parent[cursor] !== root) {
      const next = parent[cursor];
      parent[cursor] = root;
      cursor = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = places[i];
      const b = places[j];
      if (haversineM(a.lat, a.lon, b.lat, b.lon) <= nearM) union(i, j);
    }
  }
  const groups = new Map<number, string[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(places[i].key);
    else groups.set(root, [places[i].key]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
