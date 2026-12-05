#!/usr/bin/env node
// Writes contracts/fixtures/sealed-reply.json: a box sealed exactly as the Mac seals clipboard
// text (src/sealedBox.ts), opened by both the TS and Swift tests. Run once; output is committed.
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../contracts/fixtures/sealed-reply.json',
);
const b64u = (b) => Buffer.from(b).toString('base64url');
const enc = new TextEncoder();
const s = crypto.subtle;
const curve = { name: 'ECDH', namedCurve: 'P-256' };

const phone = await s.generateKey(curve, true, ['deriveBits']);
const mac = await s.generateKey(curve, true, ['deriveBits']);
const context = '0f8e7d6c-5b4a-4938-8271-605f4e3d2c1b';
const text = 'Hello from the Mac ✓ — 12:34\nhttps://example.com/a?b=c';
const shared = await s.deriveBits({ name: 'ECDH', public: phone.publicKey }, mac.privateKey, 256);
const hkdf = await s.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
const key = await s.deriveKey(
  {
    name: 'HKDF',
    hash: 'SHA-256',
    salt: enc.encode(context),
    info: enc.encode('macpilot sealed reply v1'),
  },
  hkdf,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt'],
);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(
  await s.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(context) },
    key,
    enc.encode(text),
  ),
);
const jwk = await s.exportKey('jwk', phone.privateKey);
writeFileSync(
  out,
  JSON.stringify(
    {
      description:
        'Sealed reply (clipboard.read). Key = HKDF-SHA256(ECDH, salt=context, info="macpilot sealed reply v1"); box = iv || ciphertext || tag; AAD = context.',
      phonePrivateKey: jwk.d,
      phonePublicKey: b64u(new Uint8Array(await s.exportKey('raw', phone.publicKey))),
      macPublicKey: b64u(new Uint8Array(await s.exportKey('raw', mac.publicKey))),
      context,
      box: b64u(Buffer.concat([iv, ct])),
      text,
    },
    null,
    2,
  ) + '\n',
);
console.log('wrote', out);
