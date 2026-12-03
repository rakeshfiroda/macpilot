import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatCode, isWellFormedCode, normalizeCode, randomCode } from '../../server/domain/codes';
import { keyFingerprint } from '../../server/domain/fingerprint';
import { isFresh, signedRequestMessage, verifyP256 } from '../../server/domain/signedRequest';
import { newKeyPair, signText } from '../support/helpers';

const fixtures = JSON.parse(
  readFileSync(join(__dirname, '../../../../contracts/fixtures/fingerprints.json'), 'utf8'),
);

describe('codes', () => {
  it('generates well-formed codes without ambiguous characters', () => {
    for (let i = 0; i < 200; i++) {
      const c = randomCode(10);
      expect(isWellFormedCode(c, 10)).toBe(true);
      expect(c).not.toMatch(/[ILOU]/);
    }
  });
  it('normalizes typed input', () => {
    expect(normalizeCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(normalizeCode('o1l-i')).toBe('0111');
    expect(formatCode('ABCDEFGH')).toBe('ABCD-EFGH');
    expect(isWellFormedCode('ABCU1234', 8)).toBe(false);
  });
});

describe('key fingerprint (shared with Swift)', () => {
  it.each(
    fixtures.cases.map((c: { publicKey: string; fingerprint: string }) => [
      c.publicKey,
      c.fingerprint,
    ]),
  )('%s', async (pk, fp) => {
    expect(await keyFingerprint(pk as string)).toBe(fp);
  });
});

describe('signed requests', () => {
  it('verifies a signature over method, path, timestamp and body hash', async () => {
    const kp = await newKeyPair();
    const msg = await signedRequestMessage('post', '/api/v1/pairing/challenge', 1000, '{"a":1}');
    expect(msg.split('\n').slice(0, 4)).toEqual([
      'MACPILOT-SIGNED-REQUEST-V1',
      'POST',
      '/api/v1/pairing/challenge',
      '1000',
    ]);
    const sig = await signText(kp.privateKey, msg);
    expect(await verifyP256(kp.publicKeyB64, msg, sig)).toBe(true);
    const otherBody = await signedRequestMessage(
      'post',
      '/api/v1/pairing/challenge',
      1000,
      '{"a":2}',
    );
    expect(await verifyP256(kp.publicKeyB64, otherBody, sig)).toBe(false);
    expect(await verifyP256('garbage', msg, sig)).toBe(false);
  });
  it('enforces a ±60 s window', () => {
    expect(isFresh(100_000, 160_000)).toBe(true);
    expect(isFresh(100_000, 160_001)).toBe(false);
    expect(isFresh(220_001, 160_000)).toBe(false);
    expect(isFresh(Number.NaN, 0)).toBe(false);
  });
});

describe('signed request message (shared with Swift)', () => {
  const fx = JSON.parse(
    readFileSync(join(__dirname, '../../../../contracts/fixtures/signed-requests.json'), 'utf8'),
  );
  it.each(fx.cases.map((c: any) => [c.method + ' ' + c.path, c]))('%s', async (_n, c: any) => {
    expect(await signedRequestMessage(c.method, c.path, c.timestamp, c.body)).toBe(c.message);
  });
});
