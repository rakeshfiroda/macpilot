import { describe, expect, it } from 'vitest';
import {
  buildEnvelope,
  capabilityFor,
  exportPublicKey,
  fromBase64Url,
  generateControllerKeyPair,
  importPublicKey,
  signEnvelope,
  toBase64Url,
  verifySignature,
  verifySignedCommand,
} from '../src';

const deviceId = '6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11';
const controllerId = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9';
const keyId = '9e8d7c6b-5a49-4382-a716-05f4e3d2c1b0';

describe('signing', () => {
  it('round-trips base64url', () => {
    const b = crypto.getRandomValues(new Uint8Array(33));
    expect(fromBase64Url(toBase64Url(b))).toEqual(b);
    expect(() => fromBase64Url('a+b')).toThrow();
  });

  it('creates non-extractable private keys', async () => {
    const kp = await generateControllerKeyPair();
    expect(kp.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('pkcs8', kp.privateKey)).rejects.toThrow();
  });

  it('signs and verifies a built envelope end to end', async () => {
    const kp = await generateControllerKeyPair();
    const pub = await importPublicKey(await exportPublicKey(kp.publicKey));
    const env = buildEnvelope({
      type: 'audio.output.setVolume',
      payload: { volume: 30 },
      deviceId,
      controllerId,
      keyId,
      now: 1000,
    });
    expect(env.expiresAt - env.issuedAt).toBe(10_000);
    const signed = await signEnvelope(env, kp.privateKey);
    expect(signed.signature).toHaveLength(86);
    expect(await verifySignature(signed, pub)).toBe(true);

    const other = await generateControllerKeyPair();
    expect(await verifySignature(signed, other.publicKey)).toBe(false);

    const r = await verifySignedCommand(signed, {
      deviceId,
      now: 2000,
      trustedKey: async () => pub,
      checkAndRecordReplay: async () => false,
    });
    expect(r).toMatchObject({
      ok: true,
      envelope: { type: 'audio.output.setVolume', payload: { volume: 30 } },
    });
  });

  it('does not burn a nonce when a command is rejected before the replay check', async () => {
    const kp = await generateControllerKeyPair();
    const signed = await signEnvelope(
      buildEnvelope({
        type: 'audio.output.setVolume',
        payload: { volume: 30 },
        deviceId,
        controllerId,
        keyId,
        now: 1000,
      }),
      kp.privateKey,
    );
    let recorded = 0;
    const r = await verifySignedCommand(signed, {
      deviceId,
      now: 999_999,
      trustedKey: async () => kp.publicKey,
      checkAndRecordReplay: async () => (recorded++, false),
    });
    expect(r).toMatchObject({ ok: false, code: 'COMMAND_EXPIRED' });
    expect(recorded).toBe(0);
  });
});

describe('channel capabilities', () => {
  it('scopes controllers to publish commands only', () => {
    expect(capabilityFor('controller', [deviceId])).toEqual({
      [`device:${deviceId}:commands`]: ['publish'],
      [`device:${deviceId}:results`]: ['subscribe'],
      [`device:${deviceId}:state`]: ['subscribe', 'history'],
      [`device:${deviceId}:presence`]: ['subscribe', 'presence'],
    });
  });
  it('lets the device subscribe to commands but not publish them', () => {
    const cap = capabilityFor('device', [deviceId]);
    expect(cap[`device:${deviceId}:commands`]).toEqual(['subscribe']);
    expect(Object.keys(cap).every((k) => k.startsWith(`device:${deviceId}:`))).toBe(true);
  });
  it('rejects wildcard or malformed device ids', () => {
    expect(() => capabilityFor('controller', ['*'])).toThrow();
    expect(() => capabilityFor('device', ['abc:*'])).toThrow();
  });
});
