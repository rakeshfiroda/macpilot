import { z } from 'zod';

/**
 * Phase 5 part 2: push notifications. The Mac reports typed events (never free text beyond a
 * scene or schedule name); the server turns them into the notification text here, so neither the
 * Mac nor anyone holding its key can make the phone show arbitrary messages.
 */
export const PUSH_CATEGORIES = ['automations', 'battery', 'security'] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

const label = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\u0000-\u001f\u007f<>]+$/);

export const MacEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('automation.run'),
    scene: label,
    trigger: z.enum(['phone', 'schedule']),
    outcome: z.enum(['succeeded', 'failed', 'cancelled']),
  }),
  z.object({ type: z.literal('automation.approvalNeeded'), schedule: label }),
  z.object({ type: z.literal('battery.low'), percent: z.number().int().min(0).max(100) }),
  z.object({ type: z.literal('battery.charged'), percent: z.number().int().min(0).max(100) }),
  z.object({
    type: z.literal('system.highCPU'),
    percent: z.number().int().min(0).max(100),
    minutes: z.number().int().min(1).max(120),
  }),
  z.object({ type: z.literal('system.lowStorage'), freeGB: z.number().int().min(0).max(100_000) }),
  z.object({
    type: z.literal('security.commandRefused'),
    reason: z.enum(['BAD_SIGNATURE', 'REPLAYED', 'UNTRUSTED_CONTROLLER', 'EXPIRED']),
    count: z.number().int().min(1).max(1000),
  }),
]);
export type MacEvent = z.infer<typeof MacEvent>;

/** Events the server itself raises (pairing happens through the API). */
export type ServerEvent =
  | { type: 'pairing.approved'; phone: string }
  | { type: 'pairing.rejected'; phone: string }
  | { type: 'test' };

export interface PushMessage {
  category: PushCategory | 'test';
  title: string;
  body: string;
  /** Where tapping it opens, inside the app. */
  url: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  tag: string;
  urgency: 'normal' | 'high';
}

type RefusedReason = Extract<MacEvent, { type: 'security.commandRefused' }>['reason'];
const REFUSED: Record<RefusedReason, string> = {
  BAD_SIGNATURE: 'a command with an invalid signature',
  REPLAYED: 'a repeated (replayed) command',
  UNTRUSTED_CONTROLLER: 'a command from a phone it does not trust',
  EXPIRED: 'an expired command',
};

/** The notification for an event, or null when this event does not notify. */
export function messageFor(
  event: MacEvent | ServerEvent,
  mac: { id: string; name: string },
): PushMessage | null {
  const base = `/devices/${mac.id}`;
  switch (event.type) {
    case 'automation.run':
      // A run stopped from the phone was stopped by the person holding it: nothing to tell.
      // Every other result notifies, so closing the app while a scene runs still reports back.
      if (event.outcome === 'cancelled' && event.trigger === 'phone') return null;
      return {
        category: 'automations',
        title:
          event.outcome === 'succeeded'
            ? `“${event.scene}” ran`
            : event.outcome === 'failed'
              ? `“${event.scene}” didn’t finish`
              : `“${event.scene}” was stopped`,
        body:
          event.outcome === 'succeeded'
            ? event.trigger === 'schedule'
              ? `The schedule ran on ${mac.name}.`
              : `All steps finished on ${mac.name}.`
            : event.outcome === 'failed'
              ? `A step failed on ${mac.name}. Open Activity to see which.`
              : `It was cancelled on ${mac.name} before the last step.`,
        url: `${base}/automations`,
        tag: `automation:${mac.id}:${event.scene}`,
        urgency: event.outcome === 'failed' ? 'high' : 'normal',
      };
    case 'automation.approvalNeeded':
      return {
        category: 'automations',
        title: 'A schedule needs approval',
        body: `Approve “${event.schedule}” on ${mac.name}: MacPilot › Settings › Automations.`,
        url: `${base}/automations`,
        tag: `approval:${mac.id}:${event.schedule}`,
        urgency: 'normal',
      };
    case 'battery.low':
      return {
        category: 'battery',
        title: `${mac.name} battery at ${event.percent}%`,
        body: 'It isn’t charging. Plug it in to keep it reachable.',
        url: `${base}/power`,
        tag: `battery:${mac.id}`,
        urgency: event.percent <= 10 ? 'high' : 'normal',
      };
    case 'battery.charged':
      return {
        category: 'battery',
        title: `${mac.name} is charged to ${event.percent}%`,
        body: 'You can unplug it now.',
        url: `${base}/power`,
        tag: `battery:${mac.id}`,
        urgency: 'normal',
      };
    case 'system.highCPU':
      return {
        category: 'battery',
        title: `${mac.name} has been busy for ${event.minutes} minutes`,
        body: `The processor averaged ${event.percent}%. Open Monitor to see which apps are using it.`,
        url: `${base}/monitor`,
        tag: `cpu:${mac.id}`,
        urgency: 'normal',
      };
    case 'system.lowStorage':
      return {
        category: 'battery',
        title: `${mac.name} is low on storage`,
        body: `Only ${event.freeGB} GB is free. macOS may slow down or stop updating when the disk is nearly full.`,
        url: `${base}/monitor`,
        tag: `storage:${mac.id}`,
        urgency: 'normal',
      };
    case 'security.commandRefused':
      return {
        category: 'security',
        title: `${mac.name} refused ${event.count === 1 ? 'a command' : `${event.count} commands`}`,
        body: `It received ${REFUSED[event.reason]} and did not run it. If this wasn’t you, check Settings › Phones on the Mac.`,
        url: `${base}/activity`,
        tag: `refused:${mac.id}`,
        urgency: 'high',
      };
    case 'pairing.approved':
      return {
        category: 'security',
        title: 'New phone paired',
        body: `“${event.phone}” can now control ${mac.name}. If this wasn’t you, remove it in MacPilot › Settings › Phones on the Mac.`,
        url: `${base}/settings`,
        tag: `pairing:${mac.id}`,
        urgency: 'high',
      };
    case 'pairing.rejected':
      return {
        category: 'security',
        title: 'Pairing rejected',
        body: `${mac.name} rejected a pairing request from “${event.phone}”.`,
        url: `${base}/settings`,
        tag: `pairing:${mac.id}`,
        urgency: 'normal',
      };
    case 'test':
      return {
        category: 'test',
        title: 'MacPilot notifications work',
        body: `You’ll get alerts from ${mac.name} here.`,
        url: base,
        tag: 'test',
        urgency: 'normal',
      };
  }
}

/** Push services MacPilot will deliver to. The server POSTs to the endpoint, so only these hosts
 * are accepted (no requests to arbitrary or internal addresses). */
const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    u.protocol === 'https:' &&
    u.port === '' &&
    !u.username &&
    !u.password &&
    PUSH_HOSTS.some((h) => h.test(u.hostname))
  );
}

export const PushSubscriptionInput = z.object({
  endpoint: z.string().max(1024).refine(isAllowedPushEndpoint, 'Unsupported push service.'),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,120}={0,2}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,40}={0,2}$/),
  }),
});
