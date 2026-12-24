import { describe, expect, it, vi } from "vitest";
import {
  emailSignInTarget,
  passkeyRemovalBlocked,
  passkeyRemovalGuard,
  passkeySignInCredentialId,
  twoFactorBlocksEmailSignIn,
  twoFactorBlocksPasskeySignIn,
} from "../../../../apps/api/src/two-factor-guard";
import { setupKeyFrom } from "../../../../apps/web/src/lib/settings/two-factor";

const post = (path: string, body: unknown) =>
  new Request(`https://app.example.com${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("two-factor: no emailed sign-in around it", () => {
  it("finds the email on magic-link and email-code sign-ins only", async () => {
    expect(await emailSignInTarget(post("/api/auth/sign-in/magic-link", { email: " A@Example.com " }))).toBe("a@example.com");
    expect(await emailSignInTarget(post("/api/auth/sign-in/email-otp", { email: "a@example.com", otp: "1" }))).toBe("a@example.com");
    expect(await emailSignInTarget(post("/api/auth/email-otp/send-verification-otp", { email: "a@example.com", type: "sign-in" }))).toBe("a@example.com");
    expect(await emailSignInTarget(post("/api/auth/email-otp/send-verification-otp", { email: "a@example.com", type: "email-verification" }))).toBeNull();
    expect(await emailSignInTarget(post("/api/auth/sign-in/email", { email: "a@example.com", password: "x" }))).toBeNull();
    expect(await emailSignInTarget(new Request("https://app.example.com/api/auth/sign-in/magic-link"))).toBeNull();
  });

  it("refuses only accounts with two-factor on, and leaves the body readable", async () => {
    const on = vi.fn(async () => true);
    const off = vi.fn(async () => false);
    const req = post("/api/auth/sign-in/magic-link", { email: "a@example.com" });
    const blocked = await twoFactorBlocksEmailSignIn(req, on);
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ code: "TWO_FACTOR_PASSWORD_REQUIRED" });
    expect(await twoFactorBlocksEmailSignIn(post("/api/auth/sign-in/magic-link", { email: "a@example.com" }), off)).toBeNull();
    expect(await req.json()).toEqual({ email: "a@example.com" });
    const skip = vi.fn(async () => true);
    expect(await twoFactorBlocksEmailSignIn(post("/api/auth/sign-in/email", { email: "a@example.com" }), skip)).toBeNull();
    expect(skip).not.toHaveBeenCalled();
  });

  it("spaces the setup key from the authenticator link", () => {
    expect(setupKeyFrom("otpauth://totp/Locations:a?secret=ABCDEFGHIJKLMNOP&issuer=Locations")).toBe("ABCD EFGH IJKL MNOP");
    expect(setupKeyFrom("not a uri")).toBe("");
  });
});

describe("passkey lock-out guards", () => {
  it("reads the credential id only from passkey sign-in verification and leaves the body readable", async () => {
    const req = post("/api/auth/passkey/verify-authentication", {
      response: { id: "cred-1", response: { clientDataJSON: "x" } },
    });
    expect(await passkeySignInCredentialId(req)).toBe("cred-1");
    expect(await req.json()).toMatchObject({ response: { id: "cred-1" } });
    expect(await passkeySignInCredentialId(post("/api/auth/sign-in/email", { email: "a@example.com" }))).toBeNull();
    expect(await passkeySignInCredentialId(new Request("https://app.example.com/api/auth/passkey/verify-authentication"))).toBeNull();
  });

  it("refuses passkey sign-in for accounts with two-factor on without consuming the body", async () => {
    const on = vi.fn(async (credentialId: string) => credentialId === "cred-on");
    const off = vi.fn(async () => false);
    const req = post("/api/auth/passkey/verify-authentication", { response: { id: "cred-on" } });
    const blocked = await twoFactorBlocksPasskeySignIn(req, on);
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ code: "TWO_FACTOR_PASSWORD_REQUIRED" });
    expect(on).toHaveBeenCalledWith("cred-on");
    expect(await req.json()).toEqual({ response: { id: "cred-on" } });

    expect(
      await twoFactorBlocksPasskeySignIn(
        post("/api/auth/passkey/verify-authentication", { response: { id: "cred-off" } }),
        off,
      ),
    ).toBeNull();
    const skip = vi.fn(async () => true);
    expect(
      await twoFactorBlocksPasskeySignIn(
        post("/api/auth/sign-in/email", { email: "a@example.com" }),
        skip,
      ),
    ).toBeNull();
    expect(skip).not.toHaveBeenCalled();
  });

  it("blocks removing the only passkey when no other sign-in method remains", () => {
    expect(passkeyRemovalBlocked({ passkeys: 1, otherMethods: 0 })).toBe(true);
    expect(passkeyRemovalBlocked({ passkeys: 1, otherMethods: 1 })).toBe(false);
    expect(passkeyRemovalBlocked({ passkeys: 2, otherMethods: 0 })).toBe(false);
    expect(passkeyRemovalBlocked({ passkeys: 0, otherMethods: 1 })).toBe(false);
  });

  it("returns a 403 only when deleting the owned last passkey would lock the account out", async () => {
    const lookup = vi.fn(async (_userId: string, passkeyId: string) =>
      passkeyId === "owned-last" ? { passkeys: 1, otherMethods: 0 } : passkeyId === "owned-with-password" ? { passkeys: 1, otherMethods: 1 } : null,
    );
    const deleteReq = (id: string) => post("/api/auth/passkey/delete-passkey", { id });
    const blocked = await passkeyRemovalGuard(deleteReq("owned-last"), "user-a", lookup);
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ code: "PASSKEY_LAST_SIGN_IN_METHOD" });
    expect(lookup).toHaveBeenCalledWith("user-a", "owned-last");

    expect(await passkeyRemovalGuard(deleteReq("owned-with-password"), "user-a", lookup)).toBeNull();
    expect(await passkeyRemovalGuard(deleteReq("other-user-passkey"), "user-a", lookup)).toBeNull();
    const otherRoute = vi.fn(async () => ({ passkeys: 1, otherMethods: 0 }));
    expect(await passkeyRemovalGuard(post("/api/auth/sign-in/email", { id: "owned-last" }), "user-a", otherRoute)).toBeNull();
    expect(otherRoute).not.toHaveBeenCalled();
  });
});
