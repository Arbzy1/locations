/**
 * Better Auth's two-factor plugin only steps in after a password sign-in. Signing in
 * with an emailed link or code would skip the authenticator, so for accounts with
 * two-factor on those routes are refused before Better Auth runs.
 */
import { createHttpDb, eq, sql, user } from "@locations/db";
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

/** A 403 when the request signs in by email to an account with two-factor on. */
export async function twoFactorBlocksEmailSignIn(request: Request, lookup: TwoFactorLookup): Promise<Response | null> {
  const email = await emailSignInTarget(request);
  if (!email) return null;
  if (!(await lookup(email))) return null;
  return Response.json(
    {
      error: "This account uses two-step sign-in. Sign in with your password and the code from your authenticator app.",
      code: "TWO_FACTOR_PASSWORD_REQUIRED",
    },
    { status: 403 },
  );
}
