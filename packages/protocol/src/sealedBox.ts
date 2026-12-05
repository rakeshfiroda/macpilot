/**
 * One-off encryption for sensitive results (clipboard.read): the phone sends a fresh P-256 ECDH
 * public key inside its signed command; the Mac answers with its own one-off public key and
 * AES-256-GCM ciphertext. Key = HKDF-SHA256(ECDH x-coordinate, salt = commandId, info below).
 * Box = base64url(iv[12] || ciphertext || tag[16]); additional data = commandId.
 * This keeps the text unreadable to the relay (Ably). It does not authenticate the sender beyond
 * the command being answered, and the rest of MacPilot is not end-to-end encrypted.
 */
import { fromBase64Url as base64urlDecode, toBase64Url as base64urlEncode } from './base64url';

const INFO = new TextEncoder().encode('macpilot sealed reply v1');
const enc = new TextEncoder();

export interface ReplyKey {
  /** Uncompressed P-256 point, base64url (87 characters). */
  publicKey: string;
  privateKey: CryptoKey;
}

export async function createReplyKey(): Promise<ReplyKey> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { publicKey: base64urlEncode(raw), privateKey: kp.privateKey };
}

async function aesKey(privateKey: CryptoKey, peerPublic: string, context: string, usage: KeyUsage) {
  const peer = await crypto.subtle.importKey(
    'raw',
    base64urlDecode(peerPublic) as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256);
  const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(context), info: INFO },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Opens a box from the Mac. Throws if it was not sealed for this key and context. */
export async function openReply(
  privateKey: CryptoKey,
  senderPublicKey: string,
  box: string,
  context: string,
): Promise<string> {
  const bytes = base64urlDecode(box);
  if (bytes.length < 12 + 16) throw new Error('box too short');
  const key = await aesKey(privateKey, senderPublicKey, context, 'decrypt');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(context) },
    key,
    bytes.slice(12),
  );
  return new TextDecoder('utf-8', { fatal: true }).decode(plain);
}

/** The Mac's side, for tests and fixtures. */
export async function sealReply(
  recipientPublicKey: string,
  text: string,
  context: string,
): Promise<{ publicKey: string; box: string }> {
  const eph = await createReplyKey();
  const key = await aesKey(eph.privateKey, recipientPublicKey, context, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(context) },
      key,
      enc.encode(text),
    ),
  );
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return { publicKey: eph.publicKey, box: base64urlEncode(out) };
}
