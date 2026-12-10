/**
 * Auth requests a bot could abuse (new accounts, sign-in attempts, emails sent to any
 * address), and the Turnstile actions each accepts. Shared by the browser, which
 * attaches a token only to these, and the API, which checks it.
 */
export type TurnstileAction = "signup" | "login" | "reset";

const GATED: Record<string, TurnstileAction[]> = {
  "/api/auth/sign-up/email": ["signup"],
  "/api/auth/sign-in/email": ["login"],
  "/api/auth/sign-in/magic-link": ["login"],
  // Sent from sign-in (code login) and sign-up (verify the new address).
  "/api/auth/email-otp/send-verification-otp": ["login", "signup"],
  "/api/auth/request-password-reset": ["reset"],
  "/api/auth/forget-password": ["reset"],
};

/** The actions a POST to this path accepts, or null when it needs no token. */
export function turnstileActionsFor(method: string, path: string): TurnstileAction[] | null {
  if (method.toUpperCase() !== "POST") return null;
  return GATED[path.replace(/\/+$/, "")] ?? null;
}

export const TURNSTILE_HEADER = "x-turnstile-token";
