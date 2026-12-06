import { sendNotification } from 'web-push';
import type { PushResult, PushSender, PushTarget } from '../application/ports';

/**
 * Web Push (RFC 8030/8291/8292) through the `web-push` library. Each message is encrypted to the
 * phone's subscription keys and signed with the server's VAPID private key, which only lives in
 * the server environment. Endpoints were checked against known push services when subscribed.
 */
export class WebPushSender implements PushSender {
  constructor(private readonly vapid: { subject: string; publicKey: string; privateKey: string }) {}

  async send(
    target: PushTarget,
    payload: string,
    opts: { ttlSeconds: number; urgency: 'normal' | 'high'; topic: string },
  ): Promise<PushResult> {
    try {
      await sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        payload,
        {
          vapidDetails: this.vapid,
          TTL: opts.ttlSeconds,
          urgency: opts.urgency,
          topic: opts.topic,
          timeout: 8000,
        },
      );
      return 'sent';
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      // 404/410: the browser unsubscribed or the subscription expired.
      if (status === 404 || status === 410) return 'gone';
      console.error('[macpilot] push failed', status ?? 'network');
      return 'failed';
    }
  }
}
