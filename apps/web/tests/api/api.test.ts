import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { SignJWT, importJWK } from 'jose';
import { afterAll, describe, expect, it } from 'vitest';
import { signedRequestMessage } from '../../server/domain/signedRequest';
import { newKeyPair, newUser, signText } from '../support/helpers';

const BASE = process.env.TEST_API_BASE!;
const sql = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
afterAll(() => sql.end());

async function jwtFor(
  userId: string,
  opts: { expired?: boolean; issuer?: string; role?: string } = {},
) {
  const key = await importJWK(
    JSON.parse(readFileSync(process.env.TEST_JWT_KEY_FILE!, 'utf8')),
    'ES256',
  );
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role: opts.role ?? 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject(userId)
    .setAudience('authenticated')
    .setIssuer(opts.issuer ?? process.env.TEST_JWT_ISSUER!)
    .setIssuedAt(now - 10)
    .setExpirationTime(opts.expired ? now - 5 : now + 600)
    .sign(key);
}

async function call(
  method: string,
  path: string,
  opts: {
    body?: unknown;
    token?: string;
    signer?: { key: CryptoKey; deviceId?: string; ts?: number };
  } = {},
) {
  const body = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.signer) {
    const ts = opts.signer.ts ?? Date.now();
    headers['x-macpilot-timestamp'] = String(ts);
    headers['x-macpilot-signature'] = await signText(
      opts.signer.key,
      await signedRequestMessage(method, path, ts, body),
    );
    if (opts.signer.deviceId) headers['x-macpilot-device-id'] = opts.signer.deviceId;
  }
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: method === 'GET' ? undefined : body,
  });
  return { status: res.status, json: (await res.json()) as any, headers: res.headers };
}

describe('HTTP API (built server)', () => {
  it('serves health with security headers and no-store', async () => {
    const r = await call('GET', '/api/v1/health');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ status: 'ok', protocolVersion: 1 });
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('rejects missing, expired, wrong-issuer and wrong-role tokens with the standard error format', async () => {
    const uid = await newUser(sql);
    for (const token of [
      undefined,
      await jwtFor(uid, { expired: true }),
      await jwtFor(uid, { issuer: 'https://evil.example/auth/v1' }),
      await jwtFor(uid, { role: 'anon' }),
      'not.a.jwt',
    ]) {
      const r = await call('GET', '/api/v1/devices', { token });
      expect(r.status).toBe(401);
      expect(r.json.error).toMatchObject({ code: 'UNAUTHENTICATED', retryable: false });
      expect(r.json.error.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.stringify(r.json)).not.toMatch(/stack|at \w+ \(/);
    }
  });

  it('runs the full enroll → pair → token flow over HTTP', async () => {
    const userId = await newUser(sql);
    const token = await jwtFor(userId);
    const mac = await newKeyPair();

    const start = await call('POST', '/api/v1/devices/enroll', {
      body: {
        publicKey: mac.publicKeyB64,
        name: 'API Test Mac',
        architecture: 'arm64',
        osVersion: '15.2',
      },
    });
    expect(start.status).toBe(200);
    expect(start.json.verificationUrl).toMatch(/^https:\/\/app\.example\.test\/link\?code=/);

    const pollBody = { enrollmentId: start.json.enrollmentId, pollSecret: start.json.pollSecret };
    expect(
      (
        await call('POST', '/api/v1/devices/enroll/poll', {
          body: pollBody,
          signer: { key: mac.privateKey },
        })
      ).json,
    ).toEqual({ status: 'pending' });
    // Unsigned / wrongly signed polls fail.
    expect((await call('POST', '/api/v1/devices/enroll/poll', { body: pollBody })).status).toBe(
      401,
    );
    const other = await newKeyPair();
    expect(
      (
        await call('POST', '/api/v1/devices/enroll/poll', {
          body: pollBody,
          signer: { key: other.privateKey },
        })
      ).json.error.code,
    ).toBe('BAD_SIGNATURE');

    const approve = await call('POST', '/api/v1/devices/enroll/approve', {
      token,
      body: { code: start.json.userCode },
    });
    expect(approve.status).toBe(200);
    const deviceId = approve.json.deviceId as string;
    expect(
      (
        await call('POST', '/api/v1/devices/enroll/poll', {
          body: pollBody,
          signer: { key: mac.privateKey },
        })
      ).json,
    ).toEqual({ status: 'approved', deviceId });

    const list = await call('GET', '/api/v1/devices', { token });
    expect(list.json.devices.map((d: any) => d.name)).toEqual(['API Test Mac']);

    // Device-signed requests: stale timestamp and wrong key are rejected.
    expect(
      (
        await call('POST', '/api/v1/pairing/challenge', {
          signer: { key: mac.privateKey, deviceId, ts: Date.now() - 120_000 },
        })
      ).json.error.code,
    ).toBe('STALE_REQUEST');
    expect(
      (
        await call('POST', '/api/v1/pairing/challenge', {
          signer: { key: other.privateKey, deviceId },
        })
      ).json.error.code,
    ).toBe('BAD_SIGNATURE');
    const ch = await call('POST', '/api/v1/pairing/challenge', {
      signer: { key: mac.privateKey, deviceId },
    });
    expect(ch.status).toBe(200);

    const phone = await newKeyPair();
    const claim = await call('POST', '/api/v1/pairing/claim', {
      token,
      body: {
        code: ch.json.code,
        controllerName: 'Test iPhone',
        controllerPlatform: 'ios',
        publicKey: phone.publicKeyB64,
      },
    });
    expect(claim.status).toBe(200);

    const seen = await call('GET', `/api/v1/pairing/${ch.json.challengeId}/device`, {
      signer: { key: mac.privateKey, deviceId },
    });
    expect(seen.json.controller).toMatchObject({
      name: 'Test iPhone',
      fingerprint: claim.json.fingerprint,
    });

    const tokenBody = { controllerId: claim.json.controllerId, keyId: claim.json.keyId };
    expect(
      (
        await call('POST', '/api/v1/realtime/token', {
          token,
          body: tokenBody,
          signer: { key: phone.privateKey },
        })
      ).json.error.code,
    ).toBe('NOT_PAIRED');

    expect(
      (
        await call('POST', `/api/v1/pairing/${ch.json.challengeId}/resolve`, {
          body: { approve: true },
          signer: { key: mac.privateKey, deviceId },
        })
      ).json,
    ).toEqual({ status: 'approved' });
    expect(
      (await call('GET', `/api/v1/pairing/${ch.json.challengeId}/status`, { token })).json.status,
    ).toBe('approved');

    // Controller token: needs session AND controller-key signature.
    expect(
      (await call('POST', '/api/v1/realtime/token', { token, body: tokenBody })).json.error.code,
    ).toBe('BAD_SIGNATURE');
    expect(
      (
        await call('POST', '/api/v1/realtime/token', {
          body: tokenBody,
          signer: { key: phone.privateKey },
        })
      ).json.error.code,
    ).toBe('UNAUTHENTICATED');
    const ctok = await call('POST', '/api/v1/realtime/token', {
      token,
      body: tokenBody,
      signer: { key: phone.privateKey },
    });
    expect(ctok.status).toBe(200);
    expect(ctok.json.deviceIds).toEqual([deviceId]);
    expect(ctok.json.tokenRequest).toMatchObject({
      keyName: 'testapp.testkey',
      clientId: `controller:${claim.json.controllerId}`,
    });
    const sortOps = (c: Record<string, string[]>) =>
      Object.fromEntries(Object.entries(c).map(([k, v]) => [k, [...v].sort()]));
    expect(sortOps(JSON.parse(ctok.json.tokenRequest.capability))).toEqual({
      [`device:${deviceId}:commands`]: ['publish'],
      [`device:${deviceId}:results`]: ['subscribe'],
      [`device:${deviceId}:state`]: ['history', 'subscribe'],
      [`device:${deviceId}:presence`]: ['presence', 'subscribe'],
    });
    expect(JSON.stringify(ctok.json)).not.toContain('dGVzdC1zZWNyZXQ'); // API key secret never leaks

    const dtok = await call('POST', '/api/v1/realtime/token', {
      signer: { key: mac.privateKey, deviceId },
    });
    expect(dtok.json.tokenRequest.clientId).toBe(`device:${deviceId}`);
    expect(JSON.parse(dtok.json.tokenRequest.capability)[`device:${deviceId}:commands`]).toEqual([
      'subscribe',
    ]);

    // Activity log: audited command types are stored as metadata; others are acknowledged only.
    const activityPath = `/api/v1/devices/${deviceId}/activity`;
    const report = (r: Record<string, unknown>, signed = true) =>
      call('POST', activityPath, {
        token,
        body: { ...tokenBody, sentAt: Date.now() - 1000, status: 'succeeded', ...r },
        signer: signed ? { key: phone.privateKey } : undefined,
      });
    const lockId = crypto.randomUUID();
    expect((await report({ commandId: lockId, type: 'system.lock' })).json).toEqual({
      recorded: true,
    });
    expect((await report({ commandId: lockId, type: 'system.lock' })).json).toEqual({
      recorded: true,
    }); // idempotent
    expect(
      (await report({ commandId: crypto.randomUUID(), type: 'audio.output.setVolume' })).json,
    ).toEqual({ recorded: false });
    const quitId = crypto.randomUUID();
    await report({
      commandId: quitId,
      type: 'apps.quit',
      status: 'failed',
      errorCode: 'APP_NOT_RUNNING',
      sentAt: Date.now(),
    });
    expect(
      (await report({ commandId: crypto.randomUUID(), type: 'system.format' })).json.error.code,
    ).toBe('INVALID_REQUEST');
    expect(
      (
        await report({
          commandId: crypto.randomUUID(),
          type: 'system.lock',
          sentAt: Date.now() - 2 * 86_400_000,
        })
      ).json.error.code,
    ).toBe('INVALID_REQUEST');
    expect(
      (await report({ commandId: crypto.randomUUID(), type: 'system.lock' }, false)).json.error
        .code,
    ).toBe('BAD_SIGNATURE');
    const acts = await call('GET', activityPath, { token });
    expect(acts.status).toBe(200);
    expect(acts.json.items.map((i: any) => [i.type, i.status, i.errorCode])).toEqual([
      ['apps.quit', 'failed', 'APP_NOT_RUNNING'],
      ['system.lock', 'succeeded', null],
    ]);
    expect(acts.json.items[0]).toMatchObject({ risk: 'moderate', controllerName: 'Test iPhone' });
    const rows =
      await sql`select sanitized_metadata from public.command_audit where command_id = ${lockId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.sanitized_metadata).toEqual({});

    // Another user cannot use this controller even with its key.
    const mallory = await jwtFor(await newUser(sql));
    expect((await call('GET', activityPath, { token: mallory })).json.error.code).toBe('NOT_FOUND');
    expect(
      (
        await call('POST', activityPath, {
          token: mallory,
          body: {
            ...tokenBody,
            commandId: crypto.randomUUID(),
            type: 'system.lock',
            status: 'succeeded',
            sentAt: Date.now(),
          },
          signer: { key: phone.privateKey },
        })
      ).json.error.code,
    ).toBe('FORBIDDEN');
    expect(
      (
        await call('POST', '/api/v1/realtime/token', {
          token: mallory,
          body: tokenBody,
          signer: { key: phone.privateKey },
        })
      ).json.error.code,
    ).toBe('FORBIDDEN');

    // Push notifications: subscribing needs the session AND the phone's signature; only known
    // push services are accepted; the Mac can report only its own, typed events.
    const sub = {
      endpoint: `https://web.push.apple.com/test-${crypto.randomUUID()}`,
      keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) },
    };
    const subscribe = (body: Record<string, unknown>, signed = true) =>
      call('POST', '/api/v1/push/subscriptions', {
        token,
        body: { ...tokenBody, ...body },
        signer: signed ? { key: phone.privateKey } : undefined,
      });
    expect((await subscribe({ subscription: sub, categories: ['security'] }, false)).status).toBe(
      401,
    );
    expect(
      (
        await subscribe({
          subscription: { ...sub, endpoint: 'https://evil.example/x' },
          categories: [],
        })
      ).json.error.code,
    ).toBe('INVALID_REQUEST');
    expect(
      (
        await subscribe({
          subscription: { ...sub, endpoint: 'https://127.0.0.1/x' },
          categories: [],
        })
      ).status,
    ).toBe(400);
    const ok = await subscribe({
      subscription: sub,
      categories: ['security', 'battery', 'battery'],
    });
    expect(ok.json).toEqual({ ok: true, categories: ['security', 'battery'] });
    const [stored] = await sql<{ user_id: string; categories: string[] }[]>`
      select user_id, categories from public.push_subscriptions where endpoint = ${sub.endpoint}`;
    expect(stored).toEqual({ user_id: userId, categories: ['security', 'battery'] });
    // Another account cannot remove it.
    const eve = await jwtFor(await newUser(sql));
    expect(
      (
        await call('DELETE', '/api/v1/push/subscriptions', {
          token: eve,
          body: { endpoint: sub.endpoint },
        })
      ).json,
    ).toEqual({ removed: false });
    expect(
      (
        await call('DELETE', '/api/v1/push/subscriptions', {
          token,
          body: { endpoint: sub.endpoint },
        })
      ).json,
    ).toEqual({ removed: true });

    const notifyPath = `/api/v1/devices/${deviceId}/notify`;
    const battery = { type: 'battery.low', percent: 38 };
    // Unsigned, phone-signed and free-text events are refused.
    expect((await call('POST', notifyPath, { body: battery })).status).toBe(401);
    expect(
      (
        await call('POST', notifyPath, {
          body: battery,
          signer: { key: phone.privateKey, deviceId },
        })
      ).json.error.code,
    ).toBe('BAD_SIGNATURE');
    expect(
      (
        await call('POST', notifyPath, {
          body: { type: 'message', text: 'Click this link' },
          signer: { key: mac.privateKey, deviceId },
        })
      ).status,
    ).toBe(400);
    // A valid event with no subscribed phones delivers to nobody.
    expect(
      (await call('POST', notifyPath, { body: battery, signer: { key: mac.privateKey, deviceId } }))
        .json,
    ).toEqual({ delivered: 0 });
    // A Mac cannot report for another Mac.
    expect(
      (
        await call('POST', `/api/v1/devices/${crypto.randomUUID()}/notify`, {
          body: battery,
          signer: { key: mac.privateKey, deviceId },
        })
      ).json.error.code,
    ).toBe('FORBIDDEN');
  });

  it('validates input and caps body size', async () => {
    const r = await call('POST', '/api/v1/devices/enroll', {
      body: { publicKey: 'short', name: '' },
    });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('INVALID_REQUEST');
    const big = await call('POST', '/api/v1/devices/enroll', { body: { pad: 'x'.repeat(20_000) } });
    expect(big.status).toBe(400);
    const bad = await fetch(`${BASE}/api/v1/devices/enroll`, {
      method: 'POST',
      body: '{not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(bad.status).toBe(400);
  });
});
