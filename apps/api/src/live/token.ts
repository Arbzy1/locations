/**
 * Phone sync tokens: "lt1.<durable object id>.<secret>". The id says which user's
 * buffer to open without asking the database; the secret proves the phone may write
 * to it. Only a SHA-256 hash of the secret is stored, in that user's buffer.
 */

export const TOKEN_PREFIX = "lt1";

/** A Durable Object id as the runtime prints it: 64 hex characters. */
const OBJECT_ID = /^[0-9a-f]{64}$/;
/** 32 random bytes in base64url (43 characters, no padding). */
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export type ParsedToken = { objectId: string; secret: string };

export function formatToken(objectId: string, secret: string): string {
  return `${TOKEN_PREFIX}.${objectId}.${secret}`;
}

export function parseToken(raw: string | null | undefined): ParsedToken | null {
  if (typeof raw !== "string" || raw.length > 120) return null;
  const parts = raw.trim().split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const [, objectId, secret] = parts as [string, string, string];
  if (!OBJECT_ID.test(objectId) || !SECRET.test(secret)) return null;
  return { objectId, secret };
}

function base64Url(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A new random secret: 256 bits, so a fast hash is enough to store it. */
export function newSecret(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compare two hashes in time that does not depend on where they differ. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * The token from a phone's request: a Bearer token (Overland) or the password of
 * HTTP Basic auth (OwnTracks), whose user name becomes the device label. Tokens in
 * the URL are not accepted: request URLs are logged.
 */
export function tokenFromAuthorization(header: string | null | undefined): { token: string; device: string | null } | null {
  if (typeof header !== "string" || header.length > 400) return null;
  const bearer = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (bearer) return { token: bearer[1]!, device: null };
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header.trim());
  if (!basic) return null;
  let decoded: string;
  try {
    decoded = atob(basic[1]!);
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  const device = decoded.slice(0, colon).trim().slice(0, 40) || null;
  return { token: decoded.slice(colon + 1), device };
}
