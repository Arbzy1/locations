import { useEffect, useRef, useState } from 'react';
import { usePublicConfig } from '../../hooks/useApi';
import { loadTurnstile, setTurnstileProvider, type TurnstileApi } from '../../lib/turnstile';
import { useTheme } from '../../lib/theme';
import { InlineNote } from '../ui/states';

const WAIT_MS = 15_000;

/**
 * Cloudflare's "are you human" check for one auth page, shown only when the server
 * has Turnstile configured. Each gated request takes the current token and resets the
 * widget, since a token can be used once.
 */
export default function TurnstileBox({ action }: { action: 'signup' | 'login' | 'reset' }) {
  const { data: config } = usePublicConfig();
  const siteKey = config?.turnstileSiteKey ?? null;
  const { theme } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!siteKey || !box.current) return;
    let api: TurnstileApi | null = null;
    let id: string | null = null;
    let token: string | null = null;
    let waiters: ((t: string) => void)[] = [];
    let cancelled = false;

    const take = () =>
      new Promise<string>((resolve, reject) => {
        const hand = (t: string) => {
          token = null;
          if (api && id) api.reset(id);
          resolve(t);
        };
        if (token) return hand(token);
        const timer = setTimeout(() => {
          waiters = waiters.filter((w) => w !== done);
          reject(new Error('Please complete the check that you are not a robot, then try again.'));
        }, WAIT_MS);
        const done = (t: string) => {
          clearTimeout(timer);
          hand(t);
        };
        waiters.push(done);
      });
    setTurnstileProvider(take);

    loadTurnstile()
      .then((t) => {
        if (cancelled || !box.current) return;
        api = t;
        id = t.render(box.current, {
          sitekey: siteKey,
          action,
          theme: theme === 'dark' ? 'dark' : 'light',
          'refresh-expired': 'auto',
          callback: (t2: string) => {
            setError(null);
            const next = waiters.shift();
            if (next) next(t2);
            else token = t2;
          },
          'expired-callback': () => {
            token = null;
          },
          'error-callback': () => {
            setError('The robot check failed to load. Refresh the page and try again.');
          },
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'The robot check could not load.'));

    return () => {
      cancelled = true;
      setTurnstileProvider(null);
      if (api && id) api.remove(id);
    };
  }, [siteKey, action, theme]);

  if (!siteKey) return null;
  return (
    <div className="space-y-1">
      <div ref={box} className="min-h-[65px]" />
      {error && (
        <InlineNote className="text-xs">
          {error}
        </InlineNote>
      )}
    </div>
  );
}
