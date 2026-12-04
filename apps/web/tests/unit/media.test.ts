import { describe, expect, it } from 'vitest';
import type { DeviceState } from '@macpilot/protocol';
import { formatTime, livePosition, mediaSetup, type MediaSession } from '../../app/utils/media';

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
