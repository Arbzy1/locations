import { createAuthClient } from 'better-auth/react';
import { passkeyClient } from '@better-auth/passkey/client';
import { magicLinkClient, emailOTPClient, twoFactorClient } from 'better-auth/client/plugins';
import { TURNSTILE_HEADER, turnstileActionsFor } from '@locations/db/pure';
import { turnstileTokenProvider } from './turnstile';

export const authClient = createAuthClient({
  baseURL: typeof window !== 'undefined' ? window.location.origin : '',
  plugins: [magicLinkClient(), emailOTPClient(), twoFactorClient(), passkeyClient()],
  fetchOptions: {
    // Gated requests (sign-up, sign-in, reset) carry a fresh Turnstile token when the
    // page shows the check; otherwise nothing is added.
    async onRequest(ctx) {
      const provider = turnstileTokenProvider();
      if (!provider) return ctx;
      const path = new URL(String(ctx.url), window.location.origin).pathname;
      if (!turnstileActionsFor(ctx.method ?? 'GET', path)) return ctx;
      const token = await provider();
      if (ctx.headers instanceof Headers) ctx.headers.set(TURNSTILE_HEADER, token);
      else ctx.headers = { ...(ctx.headers as Record<string, string>), [TURNSTILE_HEADER]: token } as never;
      return ctx;
    },
  },
});

export const { useSession, signIn, signOut, signUp } = authClient;

export function continueWithGoogle() {
  return authClient.signIn.social({
    provider: 'google',
    callbackURL: '/hotspots',
  });
}
