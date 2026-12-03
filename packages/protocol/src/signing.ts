import { fromBase64Url, randomBase64Url, toBase64Url } from './base64url';
import { PROTOCOL_VERSION } from './generated/catalog';
import type {
  CommandEnvelope,
  CommandPayloads,
  CommandType,
  SignedCommand,
} from './generated/types';

/** ECDSA P-256 / SHA-256. WebCrypto emits raw IEEE P1363 (r||s, 64 bytes) signatures,
 *  which is also CryptoKit's `rawRepresentation`. */
export const SIGNING_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN_PARAMS = { name: 'ECDSA', hash: 'SHA-256' } as const;

/** Default command lifetime. The Mac rejects anything older than its own limit too. */
export const DEFAULT_COMMAND_TTL_MS = 10_000;

/** Generate a controller signing key. The private key is non-extractable: it can be
 *  stored in IndexedDB and used, but its bytes can never be read back by script. */
export async function generateControllerKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(SIGNING_ALGORITHM, false, ['sign', 'verify']);
}

/** Export a public key as base64url of the 65-byte uncompressed X9.63 point
 *  (CryptoKit: `P256.Signing.PublicKey(x963Representation:)`). */
export async function exportPublicKey(key: CryptoKey): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importPublicKey(rawBase64Url: string): Promise<CryptoKey> {
  const raw = fromBase64Url(rawBase64Url);
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error('expected uncompressed P-256 point');
  return crypto.subtle.importKey('raw', raw, SIGNING_ALGORITHM, true, ['verify']);
}

export interface BuildCommandInput<T extends CommandType> {
  type: T;
  payload: CommandPayloads[T];
  deviceId: string;
  controllerId: string;
  keyId: string;
  now?: number;
  ttlMs?: number;
}

export function buildEnvelope<T extends CommandType>(input: BuildCommandInput<T>): CommandEnvelope {
  const issuedAt = input.now ?? Date.now();
  return {
    protocolVersion: PROTOCOL_VERSION,
    commandId: crypto.randomUUID(),
    deviceId: input.deviceId,
    controllerId: input.controllerId,
    type: input.type,
    issuedAt,
    expiresAt: issuedAt + (input.ttlMs ?? DEFAULT_COMMAND_TTL_MS),
    nonce: randomBase64Url(16),
    keyId: input.keyId,
    payload: input.payload as CommandEnvelope['payload'],
  };
}

export async function signEnvelope(
  envelope: CommandEnvelope,
  privateKey: CryptoKey,
): Promise<SignedCommand> {
  const text = JSON.stringify(envelope);
  const sig = await crypto.subtle.sign(SIGN_PARAMS, privateKey, new TextEncoder().encode(text));
  return { alg: 'ES256', envelope: text, signature: toBase64Url(new Uint8Array(sig)) };
}

export async function verifySignature(
  signed: SignedCommand,
  publicKey: CryptoKey,
): Promise<boolean> {
  let sig: Uint8Array<ArrayBuffer>;
  try {
    sig = fromBase64Url(signed.signature);
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  return crypto.subtle.verify(
    SIGN_PARAMS,
    publicKey,
    sig,
    new TextEncoder().encode(signed.envelope),
  );
}
