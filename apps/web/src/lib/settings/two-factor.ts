/** The secret from an otpauth:// URI, spaced in fours for typing into an app. */
export function setupKeyFrom(uri: string): string {
  try {
    const secret = new URL(uri).searchParams.get("secret") ?? "";
    return secret.replace(/(.{4})/g, "$1 ").trim();
  } catch {
    return "";
  }
}
