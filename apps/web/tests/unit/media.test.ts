import { describe, expect, it } from 'vitest';
import type { DeviceState } from '@macpilot/protocol';
import { validators } from '@macpilot/protocol';
import {
  SEARCH_KINDS,
  SLEEP_MINUTES,
  formatTime,
  groupResults,
  isCollection,
  livePosition,
  mediaSetup,
  sleepTimerText,
  type MediaSession,
  type Track,
} from '../../app/utils/media';

const playing: MediaSession = {
  status: 'ready',
  playing: true,
  positionSeconds: 10,
  positionAt: 1_000_000,
  durationSeconds: 200,
};

describe('livePosition', () => {
  it('advances while playing and clamps to the duration', () => {
    expect(livePosition(playing, 1_002_500)).toBeCloseTo(12.5);
    expect(livePosition(playing, 1_000_000 + 500_000)).toBe(200);
    expect(livePosition(playing, 999_000)).toBe(10); // phone clock behind: no going back
  });
  it('holds while paused and is null without a position', () => {
    expect(livePosition({ ...playing, playing: false }, 1_050_000)).toBe(10);
    expect(livePosition({ status: 'ready' }, 1)).toBeNull();
    expect(livePosition(undefined, 1)).toBeNull();
  });
});

describe('formatTime', () => {
  it('formats minutes and hours', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(null)).toBe('–:––');
  });
});

describe('mediaSetup', () => {
  const base: DeviceState = { browser: { chromeRunning: true, extensionConnected: true } };
  it('asks to update an older agent that reports no browser state', () => {
    expect(mediaSetup({})).toEqual({ kind: 'update' });
  });
  it('maps each session status to one next step', () => {
    const at = (status: MediaSession['status'], extra: DeviceState = {}) =>
      mediaSetup({ ...base, ...extra, media: { session: { status } } }).kind;
    expect(at('ready')).toBe('ready');
    expect(at('no_extension')).toBe('extension');
    expect(at('no_player')).toBe('player');
    expect(at('signed_out')).toBe('signed_out');
    expect(at('incompatible')).toBe('incompatible');
    expect(at('chrome_not_running')).toBe('chrome');
  });
  it('knows when Chrome is not installed', () => {
    const s = mediaSetup({
      ...base,
      media: { session: { status: 'chrome_not_running' } },
      capabilities: {
        'media.open': { supported: false, enabled: false, reason: 'BROWSER_REQUIRED' },
      },
    });
    expect(s).toEqual({ kind: 'chrome', installed: false });
  });
});

describe('search results by kind', () => {
  const t = (id: string, kind?: Track['kind']): Track => ({
    id,
    title: id,
    subtitle: '',
    artworkUrl: null,
    durationSeconds: null,
    ...(kind ? { kind } : {}),
  });
  it('groups songs and videos, then albums, artists and playlists, keeping order', () => {
    const g = groupResults([
      t('al1', 'album'),
      t('s1', 'song'),
      t('ar1', 'artist'),
      t('v1', 'video'),
      t('p1', 'playlist'),
      t('al2', 'album'),
    ]);
    expect(g.map((x) => [x.title, x.items.map((i) => i.id)])).toEqual([
      ['Songs', ['s1', 'v1']],
      ['Albums', ['al1', 'al2']],
      ['Artists', ['ar1']],
      ['Playlists', ['p1']],
    ]);
  });
  it('treats results without a kind (older Macs) as songs', () => {
    expect(groupResults([t('a'), t('b')])).toEqual([{ title: 'Songs', items: [t('a'), t('b')] }]);
    expect(isCollection(t('a'))).toBe(false);
    expect(isCollection(t('a', 'playlist'))).toBe(true);
    expect(isCollection(t('a', 'video'))).toBe(false);
  });
  it('offers only search kinds the command accepts', () => {
    for (const k of SEARCH_KINDS)
      expect(validators.payload_media_search({ query: 'x', kind: k.value }), k.value).toBe(true);
    expect(validators.payload_media_search({ query: 'x', kind: 'podcasts' })).toBe(false);
  });
});

describe('sleep timer text', () => {
  const now = 1_000_000;
  it('is null when off', () => {
    expect(sleepTimerText(null, now)).toBeNull();
    expect(sleepTimerText(undefined, now)).toBeNull();
  });
  it('counts down in minutes, then seconds', () => {
    expect(sleepTimerText({ endsAt: now + 23 * 60_000, endOfTrack: false }, now)).toBe(
      'Sleep in 23 min',
    );
    expect(sleepTimerText({ endsAt: now + 22 * 60_000 + 1, endOfTrack: false }, now)).toBe(
      'Sleep in 23 min',
    );
    expect(sleepTimerText({ endsAt: now + 45_000, endOfTrack: false }, now)).toBe('Sleep in 45 s');
    expect(sleepTimerText({ endsAt: now - 5, endOfTrack: false }, now)).toBe('Sleep in 0 s');
    expect(sleepTimerText({ endsAt: now + 90 * 60_000, endOfTrack: false }, now)).toBe(
      'Sleep in 1 h 30 min',
    );
    expect(sleepTimerText({ endsAt: now + 120 * 60_000, endOfTrack: false }, now)).toBe(
      'Sleep in 2 h',
    );
  });
  it('says end of song', () => {
    expect(sleepTimerText({ endsAt: null, endOfTrack: true }, now)).toBe('Pauses after this song');
  });
  it('offers minutes the Mac accepts', () => {
    for (const m of SLEEP_MINUTES)
      expect(
        validators.payload_media_sleepTimer({ action: 'minutes', minutes: m }),
        String(m),
      ).toBe(true);
    expect(validators.payload_media_sleepTimer({ action: 'endOfTrack' })).toBe(true);
    expect(validators.payload_media_sleepTimer({ action: 'cancel' })).toBe(true);
    expect(validators.payload_media_sleepTimer({ action: 'minutes', minutes: 241 })).toBe(false);
  });
});
