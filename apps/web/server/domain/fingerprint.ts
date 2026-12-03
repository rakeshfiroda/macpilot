import { fromBase64Url } from '@macpilot/protocol';
import { sha256 } from './codes';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Short, human-comparable fingerprint of a public key, shown on both the Mac and the
 * phone during pairing: SHA-256 over the raw X9.63 key, first 60 bits, Crockford
 * base32, grouped as XXXX-XXXX-XXXX. The Swift agent implements the same function and
 * both are checked against contracts/fixtures/fingerprints.json.
 */
export async function keyFingerprint(publicKeyBase64Url: string): Promise<string> {
  const digest = await sha256(fromBase64Url(publicKeyBase64Url));
  let out = '';
  for (let i = 0; i < 12; i++) {
    // 5-bit group i covers bits [5i, 5i+5) of the digest, most significant bit first.
    let v = 0;
    for (let b = 0; b < 5; b++) {
      const bit = i * 5 + b;
      v = (v << 1) | ((digest[bit >> 3]! >> (7 - (bit & 7))) & 1);
    }
    out += ALPHABET[v];
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}
