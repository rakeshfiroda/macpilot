#!/usr/bin/env node
// Produces /contracts/fixtures/*.json shared by the TypeScript and Swift test suites.
// ECDSA signatures are randomized, so this is run on demand (not in `generate --check`).
// The signing key is generated fresh and discarded; only the public key is stored.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../contracts/fixtures');
const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = async (key, envelope) => {
  const text = typeof envelope === 'string' ? envelope : JSON.stringify(envelope);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(text),
  );
  return { alg: 'ES256', envelope: text, signature: b64u(new Uint8Array(sig)) };
};

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
]);
const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
const now = 1796317200000;
const deviceId = '6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11';
const controllerId = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9';
const keyId = '9e8d7c6b-5a49-4382-a716-05f4e3d2c1b0';
let n = 0;
const base = (over = {}) => ({
  protocolVersion: 1,
  commandId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  deviceId,
  controllerId,
  type: 'audio.output.setVolume',
  issuedAt: now - 1000,
  expiresAt: now + 9000,
  nonce: b64u(crypto.getRandomValues(new Uint8Array(16))),
  keyId,
  payload: { volume: 45 },
  ...over,
});

const cases = [];
const add = async (name, expected, envOver, mutate) => {
  let msg = await sign(kp.privateKey, base(envOver));
  if (mutate) msg = mutate(msg);
  cases.push({ name, expected, message: msg });
  return msg;
};
const valid = await add('valid setVolume', 'ok');
cases.push({
  name: 'replay of valid setVolume',
  expected: 'REPLAYED_COMMAND',
  message: valid,
  after: 'valid setVolume',
});
await add('valid mute', 'ok', { type: 'audio.output.mute', payload: {} });
await add('valid getInfo', 'ok', { type: 'system.getInfo', payload: {} });
await add('tampered envelope', 'INVALID_SIGNATURE', {}, (m) => ({
  ...m,
  envelope: m.envelope.replace('"volume":45', '"volume":99'),
}));
await add('signature from other message', 'INVALID_SIGNATURE', {}, (m) => ({
  ...m,
  signature: valid.signature,
}));
await add('missing signature field', 'MALFORMED_MESSAGE', {}, (m) => ({
  alg: m.alg,
  envelope: m.envelope,
}));
await add('wrong algorithm', 'MALFORMED_MESSAGE', {}, (m) => ({ ...m, alg: 'HS256' }));
cases.push({
  name: 'envelope not json',
  expected: 'MALFORMED_MESSAGE',
  message: await sign(kp.privateKey, 'not json'),
});
await add('unknown controller key', 'UNTRUSTED_CONTROLLER', {
  keyId: '11111111-2222-4333-8444-555555555555',
});
await add('wrong device', 'WRONG_DEVICE', { deviceId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
await add('future protocol version', 'PROTOCOL_VERSION_UNSUPPORTED', { protocolVersion: 2 });
await add('unknown command', 'UNKNOWN_COMMAND', {
  type: 'system.shell',
  payload: { cmd: 'rm -rf /' },
});
await add('volume out of range', 'INVALID_PAYLOAD', { payload: { volume: 101 } });
await add('volume not integer', 'INVALID_PAYLOAD', { payload: { volume: 45.5 } });
await add('extra payload field', 'INVALID_PAYLOAD', { payload: { volume: 10, x: 1 } });
await add('oversized payload', 'PAYLOAD_TOO_LARGE', {
  payload: { volume: 10, pad: 'x'.repeat(200) },
});
await add('expired', 'COMMAND_EXPIRED', { issuedAt: now - 20000, expiresAt: now - 10000 });
await add('issued in the future', 'COMMAND_NOT_YET_VALID', {
  issuedAt: now + 60000,
  expiresAt: now + 65000,
});
await add('ttl too long', 'TTL_TOO_LONG', { issuedAt: now, expiresAt: now + 3600000 });
await add('expires before issue', 'TTL_TOO_LONG', { issuedAt: now, expiresAt: now - 1 });

writeFileSync(
  join(out, 'signed-commands.json'),
  JSON.stringify(
    {
      description:
        'Receiver verification cases. Evaluate in order with one replay store; `after` documents ordering dependencies.',
      now,
      deviceId,
      trustedKeys: [{ controllerId, keyId, publicKey }],
      cases,
    },
    null,
    2,
  ) + '\n',
);

// State sync cases (deterministic).
const E1 = 'epoch-1',
  E2 = 'epoch-2';
const snap = (epoch, revision, state) => ({
  type: 'device.state.snapshot',
  deviceId,
  sessionEpoch: epoch,
  revision,
  timestamp: now,
  state,
});
const patch = (epoch, revision, changes) => ({
  type: 'device.state.patch',
  deviceId,
  sessionEpoch: epoch,
  revision,
  timestamp: now,
  changes,
});
const steps = [
  {
    message: patch(E1, 1, { 'audio.output.volume': 10 }),
    expected: 'needsSnapshot',
    reason: 'noBaseline',
  },
  {
    message: snap(E1, 5, { audio: { output: { volume: 30, muted: false } } }),
    expected: 'applied',
    state: { audio: { output: { volume: 30, muted: false } } },
    revision: 5,
  },
  {
    message: patch(E1, 6, { 'audio.output.volume': 65 }),
    expected: 'applied',
    state: { audio: { output: { volume: 65, muted: false } } },
    revision: 6,
  },
  { message: patch(E1, 6, { 'audio.output.volume': 1 }), expected: 'stale' },
  { message: patch(E1, 4, { 'audio.output.volume': 1 }), expected: 'stale' },
  { message: patch(E1, 8, { 'audio.output.volume': 1 }), expected: 'needsSnapshot', reason: 'gap' },
  {
    message: patch(E1, 7, { 'audio.output.muted': true, 'device.name': 'MacBook Air' }),
    expected: 'applied',
    state: { audio: { output: { volume: 65, muted: true } }, device: { name: 'MacBook Air' } },
    revision: 7,
  },
  { message: snap(E1, 3, {}), expected: 'stale' },
  {
    message: patch(E2, 8, { 'audio.output.volume': 1 }),
    expected: 'needsSnapshot',
    reason: 'epochChanged',
  },
  {
    message: snap(E2, 0, { audio: { output: { volume: 20, muted: false } } }),
    expected: 'applied',
    state: { audio: { output: { volume: 20, muted: false } } },
    revision: 0,
  },
  { message: patch(E2, 1, { '__proto__.polluted': true }), expected: 'invalid' },
  {
    message: patch(E2, 1, { 'audio.output.volume': 101 }),
    expected: 'invalid',
    note: 'the patched state must still satisfy DeviceState',
  },
  { message: patch(E2, 1, { 'audio.output.nonexistent': 1 }), expected: 'invalid' },
  {
    message: patch(E2, 1, { 'audio.output.volume': 55 }),
    expected: 'applied',
    state: { audio: { output: { volume: 55, muted: false } } },
    revision: 1,
  },
  {
    message: {
      type: 'device.state.patch',
      deviceId,
      sessionEpoch: E2,
      revision: 2,
      timestamp: now,
      changes: {},
    },
    expected: 'invalid',
  },
];
writeFileSync(
  join(out, 'state-sync.json'),
  JSON.stringify({ description: 'Apply in order to an empty client state.', steps }, null, 2) +
    '\n',
);
console.log(`wrote ${cases.length} command cases, ${steps.length} state steps`);
