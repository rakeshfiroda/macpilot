import type { DeviceState } from '@macpilot/protocol';

export type MediaSession = NonNullable<NonNullable<DeviceState['media']>['session']>;

export interface Track {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string | null;
  durationSeconds: number | null;
  current?: boolean;
}

/**
 * Playback position now. The Mac reports a position and the Mac time it was read; both
 * clocks are network-synced, so the phone advances it locally instead of polling.
 */
export function livePosition(s: MediaSession | undefined, now: number): number | null {
  if (!s || s.positionSeconds == null) return null;
  let pos = s.positionSeconds;
  if (s.playing && s.positionAt != null) pos += Math.max(0, now - s.positionAt) / 1000;
  if (s.durationSeconds != null) pos = Math.min(pos, s.durationSeconds);
  return Math.max(0, pos);
}

export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '–:––';
  const t = Math.floor(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export type MediaSetup =
  | { kind: 'ready' }
  | { kind: 'update' }
  | { kind: 'chrome'; installed: boolean }
  | { kind: 'extension' }
  | { kind: 'player' }
  | { kind: 'signed_out' }
  | { kind: 'incompatible'; message: string };

/** What the Media screen should show, from the Mac's reported state. */
export function mediaSetup(state: DeviceState): MediaSetup {
  const s = state.media?.session;
  if (!state.browser || !s) return { kind: 'update' };
  switch (s.status) {
    case 'ready':
      return { kind: 'ready' };
    case 'chrome_not_running':
      return {
        kind: 'chrome',
        installed:
          (state.capabilities?.['media.open'] as { supported?: boolean } | undefined)?.supported !==
          false,
      };
    case 'no_extension':
      return { kind: 'extension' };
    case 'signed_out':
      return { kind: 'signed_out' };
    case 'incompatible':
      return {
        kind: 'incompatible',
        message: s.message ?? 'YouTube Music changed. Update MacPilot.',
      };
    default:
      return { kind: 'player' };
  }
}

export const REPEAT_NEXT = { off: 'all', all: 'one', one: 'off' } as const;

export interface SetupStep {
  label: string;
  done: boolean;
}

/** The Music setup checklist: what is working on the Mac and the one step that is missing. */
export function setupSteps(setup: MediaSetup): SetupStep[] {
  const order = ['update', 'chrome', 'extension', 'player'] as const;
  const at =
    setup.kind === 'ready'
      ? order.length
      : setup.kind === 'signed_out' || setup.kind === 'incompatible'
        ? 3
        : order.indexOf(setup.kind as (typeof order)[number]);
  const labels = [
    at === 0 ? 'Update MacPilot on the Mac' : 'MacPilot is up to date',
    at <= 1 ? 'Open Chrome' : 'Chrome is open',
    at <= 2 ? 'Turn on the Chrome extension' : 'Extension connected',
    setup.kind === 'signed_out'
      ? 'Sign in to YouTube Music'
      : setup.kind === 'incompatible'
        ? 'Update MacPilot for this YouTube Music'
        : at <= 3
          ? 'Open YouTube Music'
          : 'YouTube Music is open',
  ];
  return labels.map((label, i) => ({ label, done: i < at }));
}

/** Recent searches kept on this phone: newest first, no duplicates, at most 10. */
export function addRecent(list: readonly string[], q: string, max = 10): string[] {
  const t = q.trim().slice(0, 200);
  if (!t) return [...list];
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, max);
}
