import { fromBase64Url, toBase64Url } from '@macpilot/protocol';
import { sha256 } from './codes';

/**
 * Requests from the Mac agent (and controller token requests) are authenticated by a
 * P-256 signature over this string instead of a bearer secret:
 *
 *   MACPILOT-SIGNED-REQUEST-V1\n<METHOD>\n<PATH>\n<UNIX-MS>\n<base64url(SHA-256(body))>
 *
 * The timestamp must be within ±60 s of server time. Requests are only accepted for
 * idempotent or single-use operations, so replay inside that window has no extra effect.
 */
export const SIGNED_REQUEST_WINDOW_MS = 60_000;

export async function signedRequestMessage(
  method: string,
  path: string,
  timestamp: number,
  body: string,
): Promise<string> {
  const bodyHash = toBase64Url(await sha256(body));
  return `MACPILOT-SIGNED-REQUEST-V1\n${method.toUpperCase()}\n${path}\n${timestamp}\n${bodyHash}`;
}

export async function verifyP256(
  publicKeyBase64Url: string,
  message: string,
  signatureBase64Url: string,
): Promise<boolean> {
  try {
    const raw = fromBase64Url(publicKeyBase64Url);
    if (raw.length !== 65 || raw[0] !== 0x04) return false;
    const sig = fromBase64Url(signatureBase64Url);
    if (sig.length !== 64) return false;
    const key = await crypto.subtle.importKey(
      'raw',
      raw,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sig,
      new TextEncoder().encode(message),
    );
  } catch {
    return false;
  }
}

export function isFresh(timestamp: number, now: number): boolean {
  return Number.isSafeInteger(timestamp) && Math.abs(now - timestamp) <= SIGNED_REQUEST_WINDOW_MS;
}
