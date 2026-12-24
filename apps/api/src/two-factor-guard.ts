/**
 * Better Auth's two-factor plugin only steps in after a password sign-in. Signing in
 * with an emailed link, code, or a passkey would skip the authenticator, so for
 * accounts with two-factor on those routes are refused before Better Auth runs.
 * Passkey removal is also guarded so an account always keeps a way in.
 */
import { account, and, createHttpDb, eq, passkey as passkeyTable, sql, user } from "@locations/db";
import type { Env } from "./env";

/** The email a sign-in-by-email request is for, or null when it is not one. */
export async function emailSignInTarget(request: Request): Promise<string | null> {
  if (request.method.toUpperCase() !== "POST") return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const magic = path === "/api/auth/sign-in/magic-link";
  const otpSignIn = path === "/api/auth/sign-in/email-otp";
  const otpSend = path === "/api/auth/email-otp/send-verification-otp";
  if (!magic && !otpSignIn && !otpSend) return null;
  let body: { email?: unknown; type?: unknown } = {};
  try {
    body = (await request.clone().json()) as typeof body;
  } catch {
    return null;
  }
  // Codes sent to verify an address or reset a password are not sign-ins.
  if (otpSend && body.type !== "sign-in") return null;
  return typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
}

export type TwoFactorLookup = (email: string) => Promise<boolean>;

export function dbTwoFactorLookup(env: Pick<Env, "DATABASE_URL">): TwoFactorLookup {
  return async (email) => {
    const db = createHttpDb(env.DATABASE_URL);
    const rows = await db
      .select({ on: user.twoFactorEnabled })
      .from(user)
      .where(eq(sql`lower(${user.email})`, email))
      .limit(1);
    return rows[0]?.on === true;
  };
}

function twoFactorSignInRequired(): Response {
  return Response.json(
    {
      error: "This account uses two-step sign-in. Sign in with your password and the code from your authenticator app.",
      code: "TWO_FACTOR_PASSWORD_REQUIRED",
    },
    { status: 403 },
  );
}

/** A 403 when the request signs in by email to an account with two-factor on. */
export async function twoFactorBlocksEmailSignIn(request: Request, lookup: TwoFactorLookup): Promise<Response | null> {
  const email = await emailSignInTarget(request);
  if (!email) return null;
  if (!(await lookup(email))) return null;
  return twoFactorSignInRequired();
}

/** The credential id a passkey sign-in verification is for, or null for other requests. */
export async function passkeySignInCredentialId(request: Request): Promise<string | null> {
  if (request.method.toUpperCase() !== "POST") return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/auth/passkey/verify-authentication") return null;
  try {
    const body = (await request.clone().json()) as { response?: { id?: unknown } };
    return typeof body.response?.id === "string" && body.response.id ? body.response.id : null;
  } catch {
    return null;
  }
}

export type PasskeyTwoFactorLookup = (credentialId: string) => Promise<boolean>;

export function dbPasskeyTwoFactorLookup(env: Pick<Env, "DATABASE_URL">): PasskeyTwoFactorLookup {
  return async (credentialId) => {
    const db = createHttpDb(env.DATABASE_URL);
    const rows = await db
      .select({ on: user.twoFactorEnabled })
      .from(passkeyTable)
      .innerJoin(user, eq(passkeyTable.userId, user.id))
      .where(eq(passkeyTable.credentialID, credentialId))
      .limit(1);
    return rows[0]?.on === true;
  };
}

/** A 403 when a passkey sign-in belongs to an account with two-factor on. */
export async function twoFactorBlocksPasskeySignIn(
  request: Request,
  lookup: PasskeyTwoFactorLookup,
): Promise<Response | null> {
  const credentialId = await passkeySignInCredentialId(request);
  if (!credentialId) return null;
  if (!(await lookup(credentialId))) return null;
  return twoFactorSignInRequired();
}

export type SignInMethodCounts = { passkeys: number; otherMethods: number };

/** Removing one passkey must never leave an account with no way to sign in. */
export function passkeyRemovalBlocked(counts: SignInMethodCounts): boolean {
  return counts.passkeys <= 1 && counts.otherMethods <= 0;
}

export type PasskeyRemovalLookup = (
  userId: string,
  passkeyId: string,
) => Promise<SignInMethodCounts | null>;

export function dbPasskeyRemovalLookup(env: Pick<Env, "DATABASE_URL">): PasskeyRemovalLookup {
  return async (userId, passkeyId) => {
    const db = createHttpDb(env.DATABASE_URL);
    const target = await db
      .select({ id: passkeyTable.id })
      .from(passkeyTable)
      .where(and(eq(passkeyTable.userId, userId), eq(passkeyTable.id, passkeyId)))
      .limit(1);
    if (!target[0]) return null;
    const passkeys = await db
      .select({ id: passkeyTable.id })
      .from(passkeyTable)
      .where(eq(passkeyTable.userId, userId));
    const accounts = await db
      .select({ providerId: account.providerId, password: account.password })
      .from(account)
      .where(eq(account.userId, userId));
    const otherMethods = accounts.filter((row) =>
      row.providerId === "credential" ? Boolean(row.password) : true,
    ).length;
    return { passkeys: passkeys.length, otherMethods };
  };
}

/**
 * A 409/403 response when deleting the target passkey would remove the account's
 * last sign-in method. Missing or another user's passkeys return null so Better
 * Auth's own ownership check answers (not found / unauthorized).
 */
export async function passkeyRemovalGuard(
  request: Request,
  userId: string,
  lookup: PasskeyRemovalLookup,
): Promise<Response | null> {
  if (request.method.toUpperCase() !== "POST") return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/auth/passkey/delete-passkey") return null;
  let id: unknown;
  try {
    const body = (await request.clone().json()) as { id?: unknown };
    id = body.id;
  } catch {
    return null;
  }
  if (typeof id !== "string" || !id) return null;
  const counts = await lookup(userId, id);
  if (!counts || !passkeyRemovalBlocked(counts)) return null;
  return Response.json(
    {
      error: "Add another sign-in method (a password or Google) before removing your last passkey.",
      code: "PASSKEY_LAST_SIGN_IN_METHOD",
    },
    { status: 403 },
  );
}
