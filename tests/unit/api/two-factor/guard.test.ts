import { describe, expect, it, vi } from "vitest";
import { emailSignInTarget, twoFactorBlocksEmailSignIn } from "../../../../apps/api/src/two-factor-guard";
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
