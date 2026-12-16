import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, isUnauthorized } from '@locations/web/lib/api-client';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const noSleep = async () => {};

describe('apiFetch', () => {
  it('returns parsed JSON and sends credentials', async () => {
    const fetchImpl = vi.fn(async () => json(200, { ok: true }));
    await expect(apiFetch('/api/me', {}, { fetchImpl })).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('sets a JSON content type when a body is present', async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      seen = init;
      return json(200, {});
    });
    await apiFetch('/api/x', { method: 'PATCH', body: JSON.stringify({ a: 1 }) }, { fetchImpl });
    expect(new Headers(seen?.headers).get('Content-Type')).toBe('application/json');
  });

  it.each([
    [401, 'Your session has expired. Sign in again to continue.'],
    [403, 'You do not have access to do that.'],
    [404, 'That could not be found. It may have been deleted.'],
    [500, 'Something went wrong on the server. Try again in a moment.'],
  ])('status %i without a server message gets friendly copy, never a bare code', async (status, message) => {
    const fetchImpl = vi.fn(async () => json(status, {}));
    const error = await apiFetch('/api/x', {}, { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    expect((error as ApiError).message).toBe(message);
  });

  it('surfaces the server friendly message when there is one', async () => {
    const fetchImpl = vi.fn(async () => json(400, { error: 'That date range is too wide.' }));
    await expect(apiFetch('/api/x', {}, { fetchImpl })).rejects.toThrow('That date range is too wide.');
  });

  it('prefers the friendly message field where error is a code', async () => {
    const fetchImpl = vi.fn(async () =>
      json(502, { error: 'routing_unavailable', message: 'Routing is unavailable right now.', reason: 'Routing is unavailable right now.' }),
    );
    const error = await apiFetch('/api/brim/estimate', {}, { fetchImpl }).catch((e: unknown) => e);
    expect((error as ApiError).message).toBe('Routing is unavailable right now.');
    expect((error as ApiError).serverMessage).toBe('Routing is unavailable right now.');
  });

  it('401 is recognisable by status, not string matching', async () => {
    const fetchImpl = vi.fn(async () => json(401, { error: 'Sign in required' }));
    const error = await apiFetch('/api/x', {}, { fetchImpl }).catch((e: unknown) => e);
    expect(isUnauthorized(error)).toBe(true);
    expect(isUnauthorized(new Error('401 Unauthorized'))).toBe(false);
  });

  it('429 carries Retry-After and names the wait', async () => {
    const fetchImpl = vi.fn(async () => json(429, {}, { 'Retry-After': '20' }));
    const error = await apiFetch('/api/x', {}, { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryAfterSeconds).toBe(20);
    expect((error as ApiError).message).toContain('Try again in 20 seconds');
  });

  it('network failure becomes a status-0 ApiError', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const error = await apiFetch('/api/x', {}, { fetchImpl }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toContain('Could not reach the server');
  });

  it('abort errors pass through untouched', async () => {
    const abort = new Error('The operation was aborted');
    abort.name = 'AbortError';
    const fetchImpl = vi.fn(async () => {
      throw abort;
    });
    await expect(apiFetch('/api/x', {}, { fetchImpl })).rejects.toBe(abort);
  });

  it('retries a flaky GET when asked, honouring capped Retry-After', async () => {
    const delays: number[] = [];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(429, {}, { 'Retry-After': '60' }))
      .mockResolvedValueOnce(json(503, {}))
      .mockResolvedValueOnce(json(200, { ok: true }));
    await expect(
      apiFetch('/api/x', {}, { fetchImpl, retries: 2, sleep: async (ms) => void delays.push(ms) }),
    ).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([5000, 600]);
  });

  it('never retries mutations or non-retryable statuses', async () => {
    const post = vi.fn(async () => json(503, {}));
    await expect(
      apiFetch('/api/x', { method: 'POST', body: '{}' }, { fetchImpl: post, retries: 3, sleep: noSleep }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(post).toHaveBeenCalledTimes(1);

    const notFound = vi.fn(async () => json(404, {}));
    await expect(
      apiFetch('/api/x', {}, { fetchImpl: notFound, retries: 3, sleep: noSleep }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('does not retry by default (React Query owns query retries)', async () => {
    const fetchImpl = vi.fn(async () => json(503, {}));
    await expect(apiFetch('/api/x', {}, { fetchImpl, sleep: noSleep })).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
