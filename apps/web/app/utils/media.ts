import type { DeviceState } from '@macpilot/protocol';

export type MediaSession = NonNullable<NonNullable<DeviceState['media']>['session']>;

export interface Track {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string | null;
  durationSeconds: number | null;
  current?: boolean;
  /** What the result is (newer Macs; absent means a song). */
  kind?: ResultKind;
}

export type ResultKind = 'song' | 'video' | 'album' | 'artist' | 'playlist';
export type SearchKind = 'all' | 'songs' | 'albums' | 'artists' | 'playlists';
export type CollectionKind = 'album' | 'artist' | 'playlist';

export const SEARCH_KINDS: readonly { value: SearchKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'songs', label: 'Songs' },
  { value: 'albums', label: 'Albums' },
  { value: 'artists', label: 'Artists' },
  { value: 'playlists', label: 'Playlists' },
];

export function isCollection(t: Track): t is Track & { kind: CollectionKind } {
  return t.kind === 'album' || t.kind === 'artist' || t.kind === 'playlist';
}

const GROUPS: readonly { title: string; kinds: readonly ResultKind[] }[] = [
  { title: 'Songs', kinds: ['song', 'video'] },
  { title: 'Albums', kinds: ['album'] },
  { title: 'Artists', kinds: ['artist'] },
  { title: 'Playlists', kinds: ['playlist'] },
];

/** Results in sections (Songs, Albums, Artists, Playlists), each in the order the Mac sent. */
export function groupResults(items: readonly Track[]): { title: string; items: Track[] }[] {
  return GROUPS.map((g) => ({
    title: g.title,
    items: items.filter((t) => g.kinds.includes(t.kind ?? 'song')),
  })).filter((g) => g.items.length > 0);
}

export const KIND_LABEL: Record<ResultKind, string> = {
  song: 'Song',
  video: 'Video',
  album: 'Album',
  artist: 'Artist',
  playlist: 'Playlist',
};

export type SleepTimerState = { endsAt: number | null; endOfTrack: boolean } | null | undefined;

/** Options in the sleep timer sheet. */
export const SLEEP_MINUTES = [5, 15, 30, 60] as const;

/** "Sleep in 23 min", "Sleep in 45 s", "Pauses after this song", or null when off. */
export function sleepTimerText(t: SleepTimerState, now: number): string | null {
  if (!t) return null;
  if (t.endOfTrack) return 'Pauses after this song';
  if (t.endsAt == null) return null;
  const left = Math.max(0, t.endsAt - now);
  if (left < 60_000) return `Sleep in ${Math.ceil(left / 1000)} s`;
  const min = Math.ceil(left / 60_000);
  if (min < 60) return `Sleep in ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `Sleep in ${h} h${m ? ` ${m} min` : ''}`;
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
