/**
 * Browser errors to /api/client-errors, which forwards them (scrubbed) only when the
 * server has error reporting configured. A few per page load at most, no duplicates,
 * and never the page's query string.
 */
const MAX_PER_LOAD = 5;
const sent = new Set<string>();
let enabled = false;

export function setErrorReportsEnabled(on: boolean): void {
  enabled = on;
}

export function reportClientError(err: unknown): void {
  if (!enabled || sent.size >= MAX_PER_LOAD || typeof window === 'undefined') return;
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error');
  const key = `${e.name}:${e.message}`;
  if (!e.message || sent.has(key)) return;
  sent.add(key);
  const body = JSON.stringify({
    name: e.name,
    message: e.message.slice(0, 500),
    stack: (e.stack ?? '').slice(0, 4000),
    path: window.location.pathname,
  });
  void fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(
    () => undefined,
  );
}

let installed = false;

/** Catches errors no component handled. */
export function installErrorReporting(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => {
    // Script and resource load failures from other sites carry no useful detail.
    if (ev.error) reportClientError(ev.error);
  });
  window.addEventListener('unhandledrejection', (ev) => reportClientError(ev.reason));
}
