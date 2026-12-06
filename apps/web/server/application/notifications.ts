import { createHash } from 'node:crypto';
import { AppError } from '../domain/errors';
import { messageFor, type MacEvent, type ServerEvent } from '../domain/notifications';
import type { Clock, PushSender, Store } from './ports';

export interface NotifyDeps {
  store: Store;
  clock: Clock;
  push: PushSender | null;
}

/** Hourly limits, so a misbehaving Mac or a loop can't flood a phone. */
const PER_DEVICE_PER_HOUR = 30;
const PER_TAG_PER_HOUR = 6;

/**
 * Sends the notification for `event` to the owner's phones that want its category.
 * Nothing about the notification is stored. Returns how many phones it was delivered to.
 */
export async function notifyOwner(
  deps: NotifyDeps,
  mac: { id: string; userId: string; name: string },
  event: MacEvent | ServerEvent,
  opts: { controllerId?: string } = {},
): Promise<{ delivered: number; skipped?: 'not_configured' | 'no_notification' | 'rate_limited' }> {
  if (!deps.push) return { delivered: 0, skipped: 'not_configured' };
  const msg = messageFor(event, { id: mac.id, name: mac.name });
  if (!msg) return { delivered: 0, skipped: 'no_notification' };
  const now = deps.clock.now();
  if (msg.category !== 'test') {
    const tagKey = createHash('sha256').update(msg.tag).digest('hex').slice(0, 32);
    const okDevice = await deps.store.consumeRateLimit(
      `push:dev:${mac.id}`,
      PER_DEVICE_PER_HOUR,
      3600_000,
      now,
    );
    const okTag = await deps.store.consumeRateLimit(
      `push:tag:${tagKey}`,
      PER_TAG_PER_HOUR,
      3600_000,
      now,
    );
    if (!okDevice || !okTag) return { delivered: 0, skipped: 'rate_limited' };
  }
  const targets = await deps.store.listPushTargets(mac.userId, msg.category, opts.controllerId);
  const payload = JSON.stringify({
    title: msg.title,
    body: msg.body,
    url: msg.url,
    tag: msg.tag,
  });
  // Topic: at most 32 URL-safe characters; lets the push service replace an undelivered older one.
  const topic = createHash('sha256').update(msg.tag).digest('base64url').slice(0, 32);
  let delivered = 0;
  await Promise.all(
    targets.map(async (t) => {
      const result = await deps.push!.send(t, payload, {
        ttlSeconds: msg.category === 'battery' ? 3600 : 24 * 3600,
        urgency: msg.urgency,
        topic,
      });
      if (result === 'sent') delivered++;
      await deps.store.recordPushResult(t.id, result, now);
    }),
  );
  return { delivered };
}

export function requirePush(deps: NotifyDeps): void {
  if (!deps.push)
    throw new AppError(
      'SERVICE_UNAVAILABLE',
      'Notifications are not set up on the server yet (VAPID keys missing).',
    );
}
