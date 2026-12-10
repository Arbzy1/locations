/**
 * Turnstile tokens for auth requests. The widget on a sign-in page registers a
 * provider; the auth client asks it for a fresh token on each gated request
 * (paths in @locations/db turnstile-paths). With no widget (Turnstile off), nothing
 * is attached and the API does not ask for one.
 */
type Provider = () => Promise<string>;

let provider: Provider | null = null;

export function setTurnstileProvider(next: Provider | null): void {
  provider = next;
}

export function turnstileTokenProvider(): Provider | null {
  return provider;
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<void> | null = null;

export type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
  getResponse: (id: string) => string | undefined;
};

/** Loads Cloudflare's widget script once. */
export function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('The robot check could not load. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return loading.then(() => {
    if (!w.turnstile) throw new Error('The robot check could not load.');
    return w.turnstile;
  });
}
