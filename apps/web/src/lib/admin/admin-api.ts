import { ApiError, apiFetch } from "../api-client";

/** Kept for existing imports; the shared client error carries the status. */
export class AdminApiError extends ApiError {}

export async function adminJson<T>(url: string, init?: RequestInit): Promise<T> {
  return apiFetch<T>(url, init);
}
