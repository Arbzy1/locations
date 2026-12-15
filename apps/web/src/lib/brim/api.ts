import { apiFetch } from "../api-client";

/** JSON fetch for /api/brim/*. Same-origin; the session cookie carries the tenant. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, init);
}

export function asList<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}
