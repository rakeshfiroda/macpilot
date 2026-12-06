import { describe, expect, it } from 'vitest';
import {
  crumb,
  lastCrumbs,
  maskPath,
  DIAG_KEY,
  DIAG_GUARD_KEY,
  armScreenGuard,
  disarmScreenGuard,
  takeStoppedScreen,
} from '../../app/utils/diag';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe('step log', () => {
  it('removes ids and query strings from paths', () => {
    expect(maskPath('/devices/66c4c0ed-25cf-4b74-8029-dbe3daade854/media?x=1')).toBe(
      '/devices/:id/media',
    );
  });
  it('keeps the last 80 steps', () => {
    const s = memoryStorage();
    for (let i = 0; i < 100; i++) crumb(`step ${i}`, s);
    const list = JSON.parse(s.getItem(DIAG_KEY)!);
    expect(list).toHaveLength(80);
    expect(lastCrumbs(2, s)).toEqual(['step 98', 'step 99']);
  });
  it('survives damaged storage', () => {
    const s = memoryStorage();
    s.setItem(DIAG_KEY, '{bad');
    crumb('x', s);
    expect(lastCrumbs(1, s)).toEqual([]);
  });
});

describe('screen guard', () => {
  function mem(): Storage {
    const m = new Map<string, string>();
    return {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
      clear: () => m.clear(),
      key: () => null,
      get length() {
        return m.size;
      },
    };
  }
  it('reports a screen that never got past its first seconds, once', () => {
    const s = mem();
    armScreenGuard('/devices/f973b35c-0000-4000-8000-000000000000', s);
    expect(takeStoppedScreen(s)).toBe('/devices/f973b35c-0000-4000-8000-000000000000');
    expect(takeStoppedScreen(s)).toBeNull();
  });
  it('reports nothing after the screen stayed up or was left', () => {
    const s = mem();
    armScreenGuard('/devices/abc', s);
    disarmScreenGuard(s);
    expect(takeStoppedScreen(s)).toBeNull();
  });
  it('ignores damaged or foreign paths', () => {
    const s = mem();
    s.setItem(DIAG_GUARD_KEY, '{bad');
    expect(takeStoppedScreen(s)).toBeNull();
    s.setItem(DIAG_GUARD_KEY, JSON.stringify({ path: 'https://evil.example/' }));
    expect(takeStoppedScreen(s)).toBeNull();
  });
});
