/**
 * The one shared API client for the web app (issue #110).
 *
 * Every JSON call to our own API should go through `apiFetch` so error
 * handling lives in one place: the server's friendly message is surfaced
 * (never a bare "Request failed: 500"), 401 is recognisable by status
 * instead of string-matching, 429 carries its Retry-After, and flaky GETs
 * can opt into a small bounded retry. Mutations are never retried.
 */

export class ApiError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;
  /** Seconds from a Retry-After header, when the server sent one. */
  readonly retryAfterSeconds: number | null;
  /** The server's own message, or null when `message` is our fallback copy. */
  readonly serverMessage: string | null;

  constructor(
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
    serverMessage: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.serverMessage = serverMessage;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.isUnauthorized;
}

/** Friendly fallback copy when the server sends no message of its own. */
export function defaultErrorMessage(status: number, retryAfterSeconds: number | null): string {
  switch (status) {
    case 0:
      return 'Could not reach the server. Check your connection and try again.';
    case 401:
      return 'Your session has expired. Sign in again to continue.';
    case 403:
      return 'You do not have access to do that.';
    case 404:
      return 'That could not be found. It may have been deleted.';
    case 429:
      return retryAfterSeconds
        ? `You have hit the limit. Try again in ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}.`
        : 'You have hit the limit. Wait a moment and try again.';
    default:
      return status >= 500
        ? 'Something went wrong on the server. Try again in a moment.'
        : 'That request could not be completed.';
  }
}

function parseRetryAfter(res: Response): number | null {
  const raw = res.headers.get('Retry-After');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(raw);
  if (Number.isFinite(at)) return Math.max(0, Math.ceil((at - Date.now()) / 1000));
  return null;
}

export type ApiFetchOptions = {
  /**
   * Extra attempts for idempotent GET/HEAD requests that fail with a
   * network error, 429, or a gateway status (502/503/504). Default 0:
   * React Query already retries queries, so callers opt in only where
   * there is no query layer above them. Mutations never retry.
   */
  retries?: number;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests; receives the delay in milliseconds. */
  sleep?: (ms: number) => Promise<void>;
};

const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const MAX_RETRY_DELAY_MS = 5_000;

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

async function attempt<T>(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, init);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError(0, defaultErrorMessage(0, null));
  }
  const body = (await res.json().catch(() => ({}))) as T & {
    error?: unknown;
    reason?: unknown;
    message?: unknown;
  };
  if (!res.ok) {
    const retryAfterSeconds = parseRetryAfter(res);
    // `message`/`reason` are the friendly fields where `error` is a code
    // (Journey cost); elsewhere `error` itself is the friendly string.
    const serverMessage =
      [body.message, body.reason, body.error].find(
        (v): v is string => typeof v === 'string' && v.length > 0,
      ) ?? null;
    throw new ApiError(
      res.status,
      serverMessage ?? defaultErrorMessage(res.status, retryAfterSeconds),
      retryAfterSeconds,
      serverMessage,
    );
  }
  return body;
}

/**
 * Fetch JSON from our API. Sends credentials, sets a JSON content type
 * when a body is present (unless the caller set one), passes `signal`
 * through for abort, and throws `ApiError` with the server's message.
 */
export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  options: ApiFetchOptions = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const method = (init.method ?? 'GET').toUpperCase();
  const idempotent = method === 'GET' || method === 'HEAD';
  const retries = idempotent ? Math.max(0, options.retries ?? 0) : 0;

  const headers = new Headers(init.headers);
  if (init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const request: RequestInit = { credentials: 'include', ...init, headers };

  for (let tryIndex = 0; ; tryIndex++) {
    try {
      return await attempt<T>(url, request, fetchImpl);
    } catch (error) {
      const retryable =
        error instanceof ApiError &&
        (error.status === 0 || RETRYABLE_STATUSES.has(error.status));
      if (!retryable || tryIndex >= retries) throw error;
      const retryAfterMs =
        error instanceof ApiError && error.retryAfterSeconds != null
          ? error.retryAfterSeconds * 1000
          : 300 * 2 ** tryIndex;
      await sleep(Math.min(retryAfterMs, MAX_RETRY_DELAY_MS));
    }
  }
}
