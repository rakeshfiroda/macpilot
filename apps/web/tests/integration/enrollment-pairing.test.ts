import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  approveEnrollment,
  pollEnrollment,
  startEnrollment,
} from '../../server/application/enrollment';
import {
  claimPairing,
  createPairingChallenge,
  getPairingForDevice,
  getPairingForUser,
  resolvePairing,
} from '../../server/application/pairing';
import { issueControllerToken, issueDeviceToken } from '../../server/application/realtime';
import { verifyP256 } from '../../server/domain/signedRequest';
import type { RealtimeTokenIssuer } from '../../server/application/ports';
import { TestClock, newKeyPair, newUser, signText, testStore } from '../support/helpers';

const { sql, store } = testStore();
afterAll(() => sql.end());

const APP = 'https://app.example.test';
const issued: Array<{ clientId: string; capability: Record<string, string[]> }> = [];
const issuer: RealtimeTokenIssuer = {
  issue: async (clientId, capability) => (issued.push({ clientId, capability }), { clientId }),
};

async function enrollMac(clock: TestClock, userId: string) {
  const mac = await newKeyPair();
  const start = await startEnrollment(
    store,
    clock,
    {
      publicKey: mac.publicKeyB64,
      name: 'Test MacBook Air',
      architecture: 'arm64',
      clientIp: crypto.randomUUID(),
    },
    APP,
  );
  await approveEnrollment(store, clock, userId, start.userCode);
  const msg = `enroll:${start.enrollmentId}`;
  const sig = await signText(mac.privateKey, msg);
  const poll = await pollEnrollment(
    store,
    clock,
    { enrollmentId: start.enrollmentId, pollSecret: start.pollSecret },
    (pk) => verifyP256(pk, msg, sig),
  );
  if (poll.status !== 'approved') throw new Error('enrollment failed');
  return { mac, deviceId: poll.deviceId };
}

describe('device enrollment (device-code flow)', () => {
  let clock: TestClock;
  beforeEach(() => (clock = new TestClock()));

  it('links a Mac to the user who enters the code, then completes on poll', async () => {
    const alice = await newUser(sql);
    const mac = await newKeyPair();
    const start = await startEnrollment(
      store,
      clock,
      { publicKey: mac.publicKeyB64, name: 'Alice Air', clientIp: '1.1.1.1' },
      APP,
    );
    expect(start.userCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(start.verificationUrl).toBe(`${APP}/link?code=${start.userCode}`);
    expect(start.fingerprint).toMatch(/^\w{4}-\w{4}-\w{4}$/);

    const msg = `enroll:${start.enrollmentId}`;
    const sig = await signText(mac.privateKey, msg);
    const verify = (pk: string) => verifyP256(pk, msg, sig);
    expect(
      await pollEnrollment(
        store,
        clock,
        { enrollmentId: start.enrollmentId, pollSecret: start.pollSecret },
        verify,
      ),
    ).toEqual({ status: 'pending' });

    const approved = await approveEnrollment(store, clock, alice, start.userCode.toLowerCase());
    expect(approved.deviceName).toBe('Alice Air');

    const polled = await pollEnrollment(
      store,
      clock,
      { enrollmentId: start.enrollmentId, pollSecret: start.pollSecret },
      verify,
    );
    expect(polled).toEqual({ status: 'approved', deviceId: approved.deviceId });
    const [d] = await sql`select user_id from public.devices where id = ${approved.deviceId}`;
    expect(d!.user_id).toBe(alice);
  });

  it('is single-use: the same code cannot link the Mac to a second account', async () => {
    const [a, b] = [await newUser(sql), await newUser(sql)];
    const mac = await newKeyPair();
    const start = await startEnrollment(
      store,
      clock,
      { publicKey: mac.publicKeyB64, name: 'Mac', clientIp: '1.1.1.2' },
      APP,
    );
    await approveEnrollment(store, clock, a, start.userCode);
    await expect(approveEnrollment(store, clock, b, start.userCode)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  });

  it('rejects expired codes', async () => {
    const u = await newUser(sql);
    const mac = await newKeyPair();
    const start = await startEnrollment(
      store,
      clock,
      { publicKey: mac.publicKeyB64, name: 'Mac', clientIp: '1.1.1.3' },
      APP,
    );
    clock.advance(11 * 60_000);
    await expect(approveEnrollment(store, clock, u, start.userCode)).rejects.toMatchObject({
      code: 'CODE_EXPIRED',
    });
  });

  it('requires the poll secret and a signature by the enrolled key', async () => {
    const mac = await newKeyPair();
    const other = await newKeyPair();
    const start = await startEnrollment(
      store,
      clock,
      { publicKey: mac.publicKeyB64, name: 'Mac', clientIp: '1.1.1.4' },
      APP,
    );
    const msg = `enroll:${start.enrollmentId}`;
    const goodSig = await signText(mac.privateKey, msg);
    const badSig = await signText(other.privateKey, msg);
    await expect(
      pollEnrollment(
        store,
        clock,
        { enrollmentId: start.enrollmentId, pollSecret: 'wrong' },
        (pk) => verifyP256(pk, msg, goodSig),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      pollEnrollment(
        store,
        clock,
        { enrollmentId: start.enrollmentId, pollSecret: start.pollSecret },
        (pk) => verifyP256(pk, msg, badSig),
      ),
    ).rejects.toMatchObject({ code: 'BAD_SIGNATURE' });
  });

  it('rate-limits code guessing per user', async () => {
    const u = await newUser(sql);
    for (let i = 0; i < 10; i++) {
      await expect(approveEnrollment(store, clock, u, 'ZZZZ-ZZZZ')).rejects.toMatchObject({
        code: 'CODE_INVALID',
      });
    }
    await expect(approveEnrollment(store, clock, u, 'ZZZZ-ZZZZ')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  it('rejects malformed codes without touching the database', async () => {
    const u = await newUser(sql);
    await expect(
      approveEnrollment(store, clock, u, "'; drop table devices; --"),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
  });
});

describe('controller pairing', () => {
  let clock: TestClock;
  beforeEach(() => (clock = new TestClock()));

  it('claim → Mac sees name + fingerprint → approve → controller gets a scoped token', async () => {
    const alice = await newUser(sql);
    const { deviceId } = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, deviceId, APP);
    expect(ch.code).toMatch(/^\w{5}-\w{5}$/);

    const phone = await newKeyPair();
    const claim = await claimPairing(store, clock, {
      userId: alice,
      code: ch.code,
      controllerName: 'Alice iPhone',
      controllerPlatform: 'ios',
      publicKey: phone.publicKeyB64,
    });
    expect(claim.deviceId).toBe(deviceId);

    const seen = await getPairingForDevice(store, clock, deviceId, ch.challengeId);
    expect(seen.status).toBe('claimed');
    expect(seen.controller).toMatchObject({
      name: 'Alice iPhone',
      publicKey: phone.publicKeyB64,
      fingerprint: claim.fingerprint,
    });

    await expect(
      issueControllerToken(store, issuer, alice, claim.controllerId),
    ).rejects.toMatchObject({ code: 'NOT_PAIRED' });
    expect(await resolvePairing(store, clock, deviceId, ch.challengeId, true)).toEqual({
      status: 'approved',
    });
    expect((await getPairingForUser(store, clock, alice, ch.challengeId)).status).toBe('approved');

    const tok = await issueControllerToken(store, issuer, alice, claim.controllerId);
    expect(tok.deviceIds).toEqual([deviceId]);
    expect(issued.at(-1)).toEqual({
      clientId: `controller:${claim.controllerId}`,
      capability: {
        [`device:${deviceId}:commands`]: ['publish'],
        [`device:${deviceId}:results`]: ['subscribe'],
        [`device:${deviceId}:state`]: ['subscribe', 'history'],
        [`device:${deviceId}:presence`]: ['subscribe', 'presence'],
      },
    });
    await issueDeviceToken(issuer, deviceId);
    expect(issued.at(-1)!.capability[`device:${deviceId}:commands`]).toEqual(['subscribe']);
  });

  it("cannot claim another account's Mac, and the error looks like a wrong code", async () => {
    const [alice, mallory] = [await newUser(sql), await newUser(sql)];
    const { deviceId } = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, deviceId, APP);
    const phone = await newKeyPair();
    await expect(
      claimPairing(store, clock, {
        userId: mallory,
        code: ch.code,
        controllerName: 'evil',
        controllerPlatform: null,
        publicKey: phone.publicKeyB64,
      }),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    // ...and the code is still usable by the owner.
    await expect(
      claimPairing(store, clock, {
        userId: alice,
        code: ch.code,
        controllerName: 'ok',
        controllerPlatform: null,
        publicKey: phone.publicKeyB64,
      }),
    ).resolves.toMatchObject({ deviceId });
  });

  it('codes are single-use and expire after 2 minutes', async () => {
    const alice = await newUser(sql);
    const { deviceId } = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, deviceId, APP);
    const p1 = await newKeyPair();
    const p2 = await newKeyPair();
    await claimPairing(store, clock, {
      userId: alice,
      code: ch.code,
      controllerName: 'one',
      controllerPlatform: null,
      publicKey: p1.publicKeyB64,
    });
    await expect(
      claimPairing(store, clock, {
        userId: alice,
        code: ch.code,
        controllerName: 'two',
        controllerPlatform: null,
        publicKey: p2.publicKeyB64,
      }),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });

    const ch2 = await createPairingChallenge(store, clock, deviceId, APP);
    clock.advance(2 * 60_000 + 1);
    await expect(
      claimPairing(store, clock, {
        userId: alice,
        code: ch2.code,
        controllerName: 'late',
        controllerPlatform: null,
        publicKey: p2.publicKeyB64,
      }),
    ).rejects.toMatchObject({ code: 'CODE_EXPIRED' });
  });

  it('rejection on the Mac revokes the controller and its key', async () => {
    const alice = await newUser(sql);
    const { deviceId } = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, deviceId, APP);
    const phone = await newKeyPair();
    const claim = await claimPairing(store, clock, {
      userId: alice,
      code: ch.code,
      controllerName: 'unknown phone',
      controllerPlatform: null,
      publicKey: phone.publicKeyB64,
    });
    expect(await resolvePairing(store, clock, deviceId, ch.challengeId, false)).toEqual({
      status: 'rejected',
    });
    await expect(
      issueControllerToken(store, issuer, alice, claim.controllerId),
    ).rejects.toMatchObject({ code: 'CONTROLLER_REVOKED' });
    await expect(
      resolvePairing(store, clock, deviceId, ch.challengeId, true),
    ).rejects.toMatchObject({ code: 'PAIRING_NOT_CLAIMED' });
  });

  it("a Mac cannot see or resolve another device's pairing", async () => {
    const alice = await newUser(sql);
    const a = await enrollMac(clock, alice);
    const b = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, a.deviceId, APP);
    await expect(
      getPairingForDevice(store, clock, b.deviceId, ch.challengeId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      resolvePairing(store, clock, b.deviceId, ch.challengeId, true),
    ).rejects.toMatchObject({ code: 'PAIRING_NOT_CLAIMED' });
  });

  it("another user cannot get a token for someone else's controller", async () => {
    const [alice, mallory] = [await newUser(sql), await newUser(sql)];
    const { deviceId } = await enrollMac(clock, alice);
    const ch = await createPairingChallenge(store, clock, deviceId, APP);
    const phone = await newKeyPair();
    const claim = await claimPairing(store, clock, {
      userId: alice,
      code: ch.code,
      controllerName: 'p',
      controllerPlatform: null,
      publicKey: phone.publicKeyB64,
    });
    await resolvePairing(store, clock, deviceId, ch.challengeId, true);
    await expect(
      issueControllerToken(store, issuer, mallory, claim.controllerId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
