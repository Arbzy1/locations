import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { passkey } from "@better-auth/passkey";
import { magicLink } from "better-auth/plugins/magic-link";
import { emailOTP } from "better-auth/plugins/email-otp";
import { twoFactor } from "better-auth/plugins/two-factor";
import {
  account,
  createHttpDb,
  passkey as passkeyTable,
  session,
  twoFactor as twoFactorTable,
  user,
  verification,
} from "@locations/db";
import { googleAuthEnabled, type Env } from "./env";
import { allowedOrigins } from "./cors";
import { sendEmail, isDemoRecipient } from "./email";
import type { EmailKind } from "./email";
import { resolveOpsFlags } from "./ops-flags";

function siteVars(env: Env) {
  return { siteUrl: env.BETTER_AUTH_URL.replace(/\/$/, "") };
}

async function sendAuthEmail(
  env: Env,
  kind: EmailKind,
  to: string,
  vars: { url?: string; otp?: string },
) {
  await sendEmail(env, {
    kind,
    to,
    vars: { ...vars, ...siteVars(env) },
    isDemo: isDemoRecipient(env, to),
  });
}

export function decodeVerifyTokenPayload(
  urlRaw?: string,
): { email?: string; updateTo?: string; requestType?: string } | null {
  if (!urlRaw) return null;
  try {
    const token = new URL(urlRaw, "http://localhost").searchParams.get("token");
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const b64 = parts[1].replaceAll("-", "+").replaceAll("_", "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const json = atob(b64 + pad);
    const parsed = JSON.parse(json) as { email?: unknown; updateTo?: unknown; requestType?: unknown };
    return {
      email: typeof parsed.email === "string" ? parsed.email : undefined,
      updateTo: typeof parsed.updateTo === "string" ? parsed.updateTo : undefined,
      requestType: typeof parsed.requestType === "string" ? parsed.requestType : undefined,
    };
  } catch {
    return null;
  }
}

// One Better Auth instance per isolate (per env object and signup flag). Building it
// is not free and every authed request needs one; the HTTP driver holds no socket, so
// sharing it across requests is safe.
const authCache = new WeakMap<Env, Map<boolean, ReturnType<typeof buildAuth>>>();

export function createAuth(env: Env, overlay?: { disableSignUp?: boolean }) {
  const disableSignUp = overlay?.disableSignUp ?? env.DISABLE_SIGNUP === "true";
  let byFlag = authCache.get(env);
  if (!byFlag) {
    byFlag = new Map();
    authCache.set(env, byFlag);
  }
  let auth = byFlag.get(disableSignUp);
  if (!auth) {
    auth = buildAuth(env, disableSignUp);
    byFlag.set(disableSignUp, auth);
  }
  return auth;
}

function buildAuth(env: Env, disableSignUp: boolean) {
  const db = createHttpDb(env.DATABASE_URL);
  const secure = env.BETTER_AUTH_URL.startsWith("https://");
  const google = googleAuthEnabled(env);
  const authOrigin = new URL(env.BETTER_AUTH_URL);
  const origins = allowedOrigins(env);

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user,
        session,
        account,
        verification,
        twoFactor: twoFactorTable,
        passkey: passkeyTable,
      },
    }),
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    ...(google
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID!.trim(),
              clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
              disableSignUp,
            },
          },
        }
      : {}),
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: google ? (["google"] as const) : [],
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendAuthEmail(env, "password_reset_link", user.email, { url });
      },
      onPasswordReset: async ({ user }) => {
        await sendAuthEmail(env, "password_changed", user.email, {});
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        await sendAuthEmail(env, "verify_email_link", user.email, { url });
      },
      afterEmailVerification: async (verifiedUser, request) => {
        const payload = decodeVerifyTokenPayload(request?.url);
        if (payload?.updateTo && payload.requestType === "change-email-verification") {
          await sendAuthEmail(env, "email_changed", verifiedUser.email, {});
          if (payload.email && payload.email.toLowerCase() !== verifiedUser.email.toLowerCase()) {
            await sendAuthEmail(env, "email_changed", payload.email, {});
          }
        }
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
      },
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, url }) => {
          await sendAuthEmail(env, "change_email_verify", user.email, { url });
        },
      },
    },
    plugins: [
      magicLink({
        disableSignUp: true,
        expiresIn: 60 * 5,
        sendMagicLink: async ({ email, url }) => {
          await sendAuthEmail(env, "magic_link", email, { url });
        },
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        disableSignUp: true,
        sendVerificationOnSignUp: true,
        storeOTP: "hashed",
        allowedAttempts: 3,
        sendVerificationOTP: async ({ email, otp, type }) => {
          const kind: EmailKind =
            type === "sign-in"
              ? "signin_otp"
              : type === "forget-password"
                ? "verify_email_otp"
                : "verify_email_otp";
          await sendAuthEmail(env, kind, email, { otp });
        },
      }),
      // Authenticator-app codes after a password sign-in, with backup codes. Emailed
      // links and codes are refused for these accounts (twoFactorBlocksEmailSignIn).
      twoFactor({
        issuer: "Locations",
        backupCodeOptions: { amount: 10, length: 10 },
      }),
      // Passkeys are a separate phishing-resistant sign-in method. Existing password,
      // Google, magic-link and code sign-in stay available. Accounts with two-step
      // sign-in on cannot skip the authenticator through a passkey either.
      passkey({
        rpID: authOrigin.hostname,
        rpName: "Locations",
        origin: origins,
        authenticatorSelection: { userVerification: "preferred" },
        advanced: { webAuthnChallengeCookie: "passkey" },
      }),
    ],
    trustedOrigins: allowedOrigins(env),
    advanced: {
      useSecureCookies: secure,
      defaultCookieAttributes: {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
      },
    },
  });
}

export async function createAuthForEnv(env: Env) {
  const flags = await resolveOpsFlags(env);
  return createAuth(env, { disableSignUp: flags.signupDisabled });
}

export type Auth = ReturnType<typeof createAuth>;
