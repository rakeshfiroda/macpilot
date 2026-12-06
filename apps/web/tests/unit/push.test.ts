import { describe, expect, it } from 'vitest';
import { notifyOwner } from '../../server/application/notifications';
import type { PushResult, PushSender, PushTarget, Store } from '../../server/application/ports';
import {
  MacEvent,
  isAllowedPushEndpoint,
  messageFor,
  PushSubscriptionInput,
} from '../../server/domain/notifications';

const mac = { id: '11111111-1111-4111-8111-111111111111', name: 'Rakesh’s MacBook Air' };

describe('push: Mac events', () => {
  it('accepts only the typed events', () => {
    expect(MacEvent.safeParse({ type: 'battery.low', percent: 38 }).success).toBe(true);
    expect(
      MacEvent.safeParse({
        type: 'automation.run',
        scene: 'Evening',
        trigger: 'schedule',
        outcome: 'failed',
      }).success,
    ).toBe(true);
    for (const bad of [
      { type: 'message', text: 'hello' },
      { type: 'battery.low', percent: 140 },
      { type: 'automation.run', scene: '<script>', trigger: 'schedule', outcome: 'failed' },
      { type: 'automation.run', scene: 'a\nb', trigger: 'schedule', outcome: 'failed' },
      { type: 'automation.run', scene: 'x'.repeat(61), trigger: 'schedule', outcome: 'failed' },
      { type: 'security.commandRefused', reason: 'OTHER', count: 1 },
    ])
      expect(MacEvent.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('words each notification on the server', () => {
    expect(messageFor({ type: 'battery.low', percent: 38 }, mac)).toMatchObject({
      category: 'battery',
      title: 'Rakesh’s MacBook Air battery at 38%',
      url: `/devices/${mac.id}/power`,
      urgency: 'normal',
    });
    expect(messageFor({ type: 'battery.low', percent: 8 }, mac)?.urgency).toBe('high');
    expect(
      messageFor(
        { type: 'automation.run', scene: 'Evening', trigger: 'schedule', outcome: 'succeeded' },
        mac,
      ),
    ).toMatchObject({ category: 'automations', title: '“Evening” ran' });
    expect(
      messageFor(
        { type: 'automation.run', scene: 'Evening', trigger: 'phone', outcome: 'failed' },
        mac,
      )?.title,
    ).toBe('“Evening” didn’t finish');
    expect(
      messageFor({ type: 'security.commandRefused', reason: 'REPLAYED', count: 3 }, mac),
    ).toMatchObject({
      category: 'security',
      title: 'Rakesh’s MacBook Air refused 3 commands',
      urgency: 'high',
    });
    expect(messageFor({ type: 'pairing.approved', phone: 'iPhone' }, mac)?.body).toContain(
      '“iPhone” can now control',
    );
  });

  it('reports runs started from the phone too, except ones the phone stopped', () => {
    expect(
      messageFor(
        { type: 'automation.run', scene: 'Evening', trigger: 'phone', outcome: 'succeeded' },
        mac,
      ),
    ).toMatchObject({
      title: '“Evening” ran',
      body: 'All steps finished on Rakesh’s MacBook Air.',
    });
    expect(
      messageFor(
        { type: 'automation.run', scene: 'Evening', trigger: 'phone', outcome: 'cancelled' },
        mac,
      ),
    ).toBeNull();
  });
});

describe('push: endpoints', () => {
  it('only allows the known push services', () => {
    for (const ok of [
      'https://web.push.apple.com/QH1abc',
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ])
      expect(isAllowedPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      'http://web.push.apple.com/x',
      'https://web.push.apple.com:8443/x',
      'https://web.push.apple.com.evil.example/x',
      'https://user:pw@web.push.apple.com/x',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'not a url',
    ])
      expect(isAllowedPushEndpoint(bad), bad).toBe(false);
  });

  it('checks the subscription keys', () => {
    const keys = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };
    expect(
      PushSubscriptionInput.safeParse({ endpoint: 'https://web.push.apple.com/x', keys }).success,
    ).toBe(true);
    expect(
      PushSubscriptionInput.safeParse({
        endpoint: 'https://web.push.apple.com/x',
        keys: { ...keys, auth: '!' },
      }).success,
    ).toBe(false);
  });
});

describe('push: sending', () => {
  function fakes(results: PushResult[]) {
    const sent: Array<{ target: PushTarget; payload: string; urgency: string }> = [];
    const recorded: Array<[string, PushResult]> = [];
    let limitOk = true;
    const targets: PushTarget[] = results.map((_, i) => ({
      id: `t${i}`,
      endpoint: `https://web.push.apple.com/${i}`,
      p256dh: 'p',
      auth: 'a',
    }));
    const store = {
      consumeRateLimit: async () => limitOk,
      listPushTargets: async () => targets,
      recordPushResult: async (id: string, r: PushResult) => void recorded.push([id, r]),
    } as unknown as Store;
    let i = 0;
    const push: PushSender = {
      send: async (target, payload, opts) => {
        sent.push({ target, payload, urgency: opts.urgency });
        return results[i++]!;
      },
    };
    return {
      deps: { store, clock: { now: () => new Date(0) }, push },
      sent,
      recorded,
      block: () => (limitOk = false),
    };
  }
  const owner = { ...mac, userId: 'u1' };

  it('sends the server-worded payload and records each result', async () => {
    const f = fakes(['sent', 'gone', 'failed']);
    const out = await notifyOwner(f.deps, owner, { type: 'battery.low', percent: 38 });
    expect(out).toEqual({ delivered: 1 });
    expect(JSON.parse(f.sent[0]!.payload)).toEqual({
      title: 'Rakesh’s MacBook Air battery at 38%',
      body: 'It isn’t charging. Plug it in to keep it reachable.',
      url: `/devices/${mac.id}/power`,
      tag: `battery:${mac.id}`,
    });
    expect(f.recorded).toEqual([
      ['t0', 'sent'],
      ['t1', 'gone'],
      ['t2', 'failed'],
    ]);
  });

  it('is rate limited and reports when push is not configured', async () => {
    const f = fakes(['sent']);
    f.block();
    expect(await notifyOwner(f.deps, owner, { type: 'battery.low', percent: 38 })).toEqual({
      delivered: 0,
      skipped: 'rate_limited',
    });
    expect(f.sent).toHaveLength(0);
    expect(
      await notifyOwner({ ...f.deps, push: null }, owner, { type: 'battery.low', percent: 38 }),
    ).toEqual({ delivered: 0, skipped: 'not_configured' });
  });
});

describe('push: phone helpers', async () => {
  const { pushSupport, isIOSDevice, vapidKeyBytes, subscriptionBody, cleanKinds } =
    await import('../../app/utils/push');
  const env = {
    hasPushManager: true,
    hasNotification: true,
    hasServiceWorker: true,
    isIOS: false,
    standalone: false,
    publicKey: 'BKey',
  };

  it('tells what stops notifications on this phone', () => {
    expect(pushSupport(env)).toBe('ok');
    expect(pushSupport({ ...env, isIOS: true, hasPushManager: false })).toBe('needs-install');
    expect(pushSupport({ ...env, isIOS: true, standalone: true })).toBe('ok');
    expect(pushSupport({ ...env, hasPushManager: false })).toBe('unsupported');
    expect(pushSupport({ ...env, publicKey: '' })).toBe('not-configured');
  });

  it('spots iPhones and iPads', () => {
    expect(isIOSDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)', 'iPhone', 5)).toBe(
      true,
    );
    expect(isIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(
      true,
    );
    expect(isIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(
      false,
    );
  });

  it('decodes the VAPID key and keeps only the subscription fields', () => {
    expect([...vapidKeyBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
    expect(
      subscriptionBody({
        endpoint: 'https://web.push.apple.com/x',
        expirationTime: null,
        keys: { p256dh: 'p', auth: 'a', extra: 'x' },
      }),
    ).toEqual({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'p', auth: 'a' } });
    expect(() => subscriptionBody({ endpoint: 'https://web.push.apple.com/x' })).toThrow();
    expect(cleanKinds(['security', 'nope', 'battery'])).toEqual(['battery', 'security']);
    expect(cleanKinds(null)).toEqual(['automations', 'battery', 'security']);
  });
});

describe('push: shared fixture with the Mac', () => {
  it('accepts every event the Mac sends', async () => {
    const { readFileSync } = await import('node:fs');
    const fx = JSON.parse(
      readFileSync(
        new URL('../../../../contracts/fixtures/push-events.json', import.meta.url),
        'utf8',
      ),
    ) as { events: unknown[] };
    expect(fx.events.length).toBeGreaterThan(0);
    for (const e of fx.events) expect(MacEvent.safeParse(e).success, JSON.stringify(e)).toBe(true);
  });
});
