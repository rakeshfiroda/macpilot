import { describe, expect, it } from 'vitest';
import { WIDGETS, defaultPrefs, moveWidget, normalizePrefs } from '../../app/utils/prefs';
import { HISTORY_MAX, mergeHistory, typicalLatency } from '../../app/utils/history';
import { cacheableState } from '../../app/utils/stateCache';
import { clearUserData, localKey, readLocal, writeLocal } from '../../app/utils/localData';
import { favoriteAction } from '../../app/utils/favorites';
import { ago } from '../../app/utils/time';
import type { TrackedCommand } from '../../app/utils/deviceSession';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('dashboard prefs', () => {
  it('defaults show every widget', () => {
    expect(defaultPrefs().widgets.map((w) => w.id)).toEqual([...WIDGETS]);
  });

  it('keeps stored order, drops unknown entries and appends new widgets', () => {
    const p = normalizePrefs({
      widgets: [
        { id: 'battery', visible: false },
        { id: 'nope', visible: true },
        { id: 'output' },
        { id: 'battery', visible: true },
      ],
      hideUnsupported: false,
      favoriteActions: ['lock', 'lock', 'rm -rf', 'next'],
      favoriteApps: [
        { bundleId: 'com.apple.Safari', name: 'Safari' },
        { bundleId: 'bad id!', name: 'x' },
        { bundleId: 'com.apple.Safari', name: 'dupe' },
      ],
    });
    const stored = p.widgets.filter((w) => w.id === 'battery' || w.id === 'output');
    expect(stored).toEqual([
      { id: 'battery', visible: false },
      { id: 'output', visible: true },
    ]);
    expect(p.widgets.map((w) => w.id).sort()).toEqual([...WIDGETS].sort());
    expect(p.hideUnsupported).toBe(false);
    expect(p.favoriteActions).toEqual(['lock', 'next', 'micMute']); // new action offered once
    expect(p.favoriteApps).toEqual([{ bundleId: 'com.apple.Safari', name: 'Safari' }]);
  });

  it('falls back to defaults for junk', () => {
    expect(normalizePrefs('x')).toEqual(defaultPrefs());
    expect(normalizePrefs(null)).toEqual(defaultPrefs());
  });

  it('moves widgets within bounds', () => {
    const w = defaultPrefs().widgets;
    // Scenes are pinned first: they don't move, and nothing moves above them.
    expect(moveWidget(w, 'scenes', 1)).toBe(w);
    expect(moveWidget(w, 'favorites', -1)).toBe(w);
    expect(
      moveWidget(w, 'nowPlaying', -1)
        .map((x) => x.id)
        .slice(0, 3),
    ).toEqual(['scenes', 'nowPlaying', 'favorites']);
    expect(moveWidget(w, 'clipboard', 1)).toBe(w);
  });
});

describe('command history', () => {
  const cmd = (id: string, type: string, status: string, sentAt: number): TrackedCommand =>
    ({ commandId: id, type, status, sentAt }) as TrackedCommand;

  it('adds finished, user-visible commands newest first and skips the rest', () => {
    const log = mergeHistory(
      [],
      [
        cmd('a', 'system.lock', 'succeeded', 1),
        cmd('b', 'apps.icon', 'succeeded', 2),
        cmd('c', 'media.next', 'accepted', 3),
        {
          ...cmd('d', 'apps.quit', 'failed', 4),
          error: { code: 'APP_NOT_RUNNING', message: 'x'.repeat(500) },
        },
      ],
    );
    expect(log.map((e) => e.id)).toEqual(['d', 'a']);
    expect(log[0]!.error!.message).toHaveLength(160);
  });

  it('returns the same log when nothing changed, and stays bounded', () => {
    const log = mergeHistory([], [cmd('a', 'system.lock', 'succeeded', 1)]);
    expect(mergeHistory(log, [cmd('a', 'system.lock', 'succeeded', 1)])).toBe(log);
    const many = Array.from({ length: HISTORY_MAX + 20 }, (_, i) =>
      cmd(`id${i}`, 'display.sleep', 'succeeded', i),
    );
    const big = mergeHistory([], many);
    expect(big).toHaveLength(HISTORY_MAX);
    expect(big[0]!.id).toBe(`id${HISTORY_MAX + 19}`);
  });
});

describe('last known state', () => {
  it('keeps only what is shown offline and never claims playback', () => {
    const s = cacheableState({
      device: { name: 'Mac' },
      audio: { output: { volume: 40 } },
      apps: { running: [] },
      monitor: { live: true },
      media: { session: { status: 'ready', title: 'Song', playing: true } },
    } as never);
    expect(Object.keys(s).sort()).toEqual(['audio', 'device', 'media']);
    expect(s.media?.session?.playing).toBe(false);
  });
});

describe('local data', () => {
  it('namespaces per user and Mac, and sign-out clears only user data', () => {
    const st = new MemStorage();
    st.setItem('mp:appearance', 'light');
    writeLocal(localKey('u1', 'd1', 'prefs'), { a: 1 }, st);
    writeLocal(localKey('u2', 'd1', 'history'), [1], st);
    expect(readLocal(localKey('u1', 'd1', 'prefs'), st)).toEqual({ a: 1 });
    expect(readLocal(localKey('u1', 'd2', 'prefs'), st)).toBeNull();
    st.setItem(localKey('u1', 'd1', 'state'), '{not json');
    expect(readLocal(localKey('u1', 'd1', 'state'), st)).toBeNull();
    clearUserData(st);
    expect(st.length).toBe(1);
    expect(st.getItem('mp:appearance')).toBe('light');
  });
});

describe('favorite actions', () => {
  it('reflect the Mac state in their label', () => {
    expect(favoriteAction('mute', { audio: { output: { muted: true } } } as never).label).toBe(
      'Unmute',
    );
    expect(
      favoriteAction('playPause', {
        media: { session: { status: 'ready', playing: true } },
      } as never).label,
    ).toBe('Pause');
    expect(favoriteAction('lock', {}).capability).toBe('system.lock');
  });
});

describe('time', () => {
  it('formats elapsed time', () => {
    expect(ago(5_000)).toBe('5 s ago');
    expect(ago(5 * 60_000)).toBe('5 min ago');
    expect(ago(3 * 3_600_000)).toBe('3 h ago');
    expect(ago(3 * 86_400_000)).toBe('3 days ago');
  });
});

describe('response time', () => {
  it('keeps the measured time in history', () => {
    const c = {
      commandId: 'a',
      type: 'system.lock',
      status: 'succeeded',
      sentAt: 1,
      rttMs: 141.6,
    } as TrackedCommand;
    expect(mergeHistory([], [c])[0]).toMatchObject({ id: 'a', ms: 142 });
  });

  it('reports the median of the last 10, only with at least 3 samples', () => {
    expect(typicalLatency([100, 200])).toBeNull();
    expect(typicalLatency([120, 900, 140])).toBe(140);
    expect(typicalLatency([100, 120, 140, 160])).toBe(130);
    expect(typicalLatency([...Array(10).fill(100), 5000, 5000, 5000])).toBe(100);
    expect(typicalLatency([NaN, -1, 100, 110, 120])).toBe(110);
  });
});
