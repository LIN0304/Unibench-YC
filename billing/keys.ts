import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SECRET_LENGTH = 32; // ~190 bits

export interface IssuedKey {
  /** Shown to the customer once. Never stored. */
  plaintext: string;
  /** First characters, safe to show in a dashboard ("ub_test_AbC1…"). */
  prefix: string;
  /** HMAC-SHA256 of the plaintext with the server pepper. This is what is stored. */
  hash: string;
}

function randomBase62(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 248 = 4 * 62, reject the tail to keep the distribution uniform.
      if (byte < 248 && out.length < length) out += ALPHABET[byte % 62];
    }
  }
  return out;
}

export function hashApiKey(plaintext: string, pepper: string): string {
  return createHmac("sha256", pepper).update(plaintext).digest("hex");
}

export function issueApiKey(mode: "test" | "live", pepper: string): IssuedKey {
  const plaintext = `ub_${mode}_${randomBase62(SECRET_LENGTH)}`;
  return { plaintext, prefix: plaintext.slice(0, 12), hash: hashApiKey(plaintext, pepper) };
}

export function looksLikeApiKey(value: string): boolean {
  return /^ub_(test|live)_[0-9A-Za-z]{32}$/.test(value);
}

/** Constant-time comparison of two hex hashes. */
export function hashesEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Reads "Authorization: Bearer ub_…" or "x-api-key: ub_…". */
export function apiKeyFromHeaders(headers: Headers): string | null {
  const auth = headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return headers.get("x-api-key")?.trim() || null;
}
