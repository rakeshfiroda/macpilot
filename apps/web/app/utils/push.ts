/**
 * Web Push helpers that don't touch the browser (unit-tested). The composable `usePush` uses them.
 */
export const PUSH_KINDS = [
  {
    id: 'automations',
    label: 'Automations',
    detail: 'A scene or schedule finished or failed, or a schedule needs approval.',
    icon: 'sparkles',
    iconBg: '#bf5af2',
  },
  {
    id: 'battery',
    label: 'Battery & Mac health',
    detail:
      'Low battery, charged, a long stretch of high processor use, or low storage (each can be switched off on the Mac).',
    icon: 'battery',
    iconBg: '#34c759',
  },
  {
    id: 'security',
    label: 'Security',
    detail: 'A phone was paired or rejected, or the Mac refused a command.',
    icon: 'shield',
    iconBg: '#ff3b30',
  },
] as const;
export type PushKind = (typeof PUSH_KINDS)[number]['id'];
export const ALL_PUSH_KINDS: PushKind[] = PUSH_KINDS.map((k) => k.id);

export type PushSupport =
  /** Ready to ask for permission. */
  | 'ok'
  /** iPhone/iPad Safari: Web Push only works from the Home Screen app. */
  | 'needs-install'
  /** This browser has no Web Push. */
  | 'unsupported'
  /** The server has no VAPID key yet. */
  | 'not-configured';

export function pushSupport(env: {
  hasPushManager: boolean;
  hasNotification: boolean;
  hasServiceWorker: boolean;
  isIOS: boolean;
  standalone: boolean;
  publicKey: string;
}): PushSupport {
  if (env.isIOS && !env.standalone) return 'needs-install';
  if (!env.hasPushManager || !env.hasNotification || !env.hasServiceWorker) return 'unsupported';
  if (!env.publicKey) return 'not-configured';
  return 'ok';
}

export function isIOSDevice(ua: string, platform: string, maxTouchPoints: number): boolean {
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  return /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

/** The VAPID public key (base64url) as the bytes `pushManager.subscribe` wants. */
export function vapidKeyBytes(key: string): Uint8Array<ArrayBuffer> {
  const b64 = (key + '='.repeat((4 - (key.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Only the fields the server takes, from a PushSubscription's toJSON(). */
export function subscriptionBody(json: PushSubscriptionJSON): {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth)
    throw new Error('The browser returned an incomplete subscription.');
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

/** Saved on this phone: which subscription was registered and which kinds were chosen. */
export interface PushRecord {
  endpoint: string;
  categories: PushKind[];
}

export function cleanKinds(v: unknown): PushKind[] {
  if (!Array.isArray(v)) return [...ALL_PUSH_KINDS];
  return ALL_PUSH_KINDS.filter((k) => v.includes(k));
}
