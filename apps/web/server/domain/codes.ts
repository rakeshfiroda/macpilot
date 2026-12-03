// Human-typeable one-time codes. Crockford base32 (no I, L, O, U) avoids ambiguity.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  // 256 is divisible by 32, so `b & 31` is unbiased.
  for (const b of bytes) out += ALPHABET[b & 31];
  return out;
}

/** Normalize user input: uppercase, strip separators, map look-alikes (Crockford). */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
}

export function isWellFormedCode(code: string, length: number): boolean {
  return code.length === length && [...code].every((c) => ALPHABET.includes(c));
}

/** Enrollment user codes: 8 chars = 40 bits, shown as XXXX-XXXX, 10 min TTL, 5 attempts. */
export const USER_CODE_LENGTH = 8;
/** Pairing codes: 10 chars = 50 bits, shown as XXXXX-XXXXX, 2 min TTL, 5 attempts. */
export const PAIRING_CODE_LENGTH = 10;
export const ENROLLMENT_TTL_MS = 10 * 60_000;
export const PAIRING_TTL_MS = 2 * 60_000;
export const MAX_CODE_ATTEMPTS = 5;

export function formatCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

export async function sha256(data: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
}
