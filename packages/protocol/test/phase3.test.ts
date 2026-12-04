import { describe, expect, it } from 'vitest';
import { PAYLOAD_VALIDATORS, RESULT_VALIDATORS, validators } from '../src';

describe('Phase 3 contracts', () => {
  it('validates local messages between extension and agent', () => {
    const ok = [
      { v: 1, kind: 'hello', extensionVersion: '0.3.0', adapters: ['youtube_music'] },
      { v: 1, kind: 'request', id: 'r1', op: 'media.play', params: {} },
      { v: 1, kind: 'response', id: 'r1', ok: true, result: { accepted: true } },
      { v: 1, kind: 'response', id: 'r1', ok: false, error: { code: 'NO_PLAYER', message: 'x' } },
      {
        v: 1,
        kind: 'state',
        session: {
          status: 'ready',
          provider: 'youtube_music',
          title: 'Song',
          artist: 'Artist',
          artworkUrl: 'https://lh3.googleusercontent.com/a',
          playing: true,
          positionSeconds: 12.5,
          durationSeconds: 200,
          positionAt: 1,
        },
      },
    ];
    for (const m of ok) expect(validators.validateLocalMessage(m), JSON.stringify(m)).toBe(true);
    const bad = [
      { v: 2, kind: 'hello', extensionVersion: '1', adapters: [] },
      { v: 1, kind: 'request', id: 'r1', op: 'system.sleep', params: {} },
      { v: 1, kind: 'request', id: 'r 1', op: 'media.play', params: {} },
      { v: 1, kind: 'exec', cmd: 'ls' },
      { v: 1, kind: 'state', session: { status: 'ready', artworkUrl: 'http://insecure/a' } },
    ];
    for (const m of bad) expect(validators.validateLocalMessage(m), JSON.stringify(m)).toBe(false);
  });

  it('restricts browser and media payloads', () => {
    expect(PAYLOAD_VALIDATORS['browser.openTab']({ url: 'https://example.com/x' })).toBe(true);
    expect(PAYLOAD_VALIDATORS['browser.openTab']({ url: 'file:///etc/passwd' })).toBe(false);
    expect(PAYLOAD_VALIDATORS['browser.openTab']({ url: 'javascript:alert(1)' })).toBe(false);
    expect(PAYLOAD_VALIDATORS['browser.closeTabs']({ tabIds: [1, 2] })).toBe(true);
    expect(PAYLOAD_VALIDATORS['browser.closeTabs']({ tabIds: [] })).toBe(false);
    expect(PAYLOAD_VALIDATORS['browser.closeTabs']({ tabIds: [1, 1] })).toBe(false);
    expect(PAYLOAD_VALIDATORS['media.playTrack']({ trackId: 'dQw4w9WgXcQ' })).toBe(true);
    expect(PAYLOAD_VALIDATORS['media.playTrack']({ trackId: '../x' })).toBe(false);
    expect(PAYLOAD_VALIDATORS['media.search']({ query: '' })).toBe(false);
    expect(
      RESULT_VALIDATORS['media.search']({
        results: [
          { id: 'dQw4w9WgXcQ', title: 'T', subtitle: 'A', artworkUrl: null, durationSeconds: 212 },
        ],
      }),
    ).toBe(true);
  });
});
