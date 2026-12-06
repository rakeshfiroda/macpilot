import { describe, expect, it } from 'vitest';
import { createIconLoader } from '../../app/utils/iconLoader';

function setup(initiallyReady: boolean) {
  let ready = initiallyReady;
  const got: Record<string, string | null> = {};
  const asked: string[] = [];
  const pending: Array<() => void> = [];
  const loader = createIconLoader({
    ready: () => ready,
    has: (id) => id in got,
    fetch: (id) => {
      asked.push(id);
      return new Promise((r) => pending.push(() => r(`icon:${id}`)));
    },
    set: (id, url) => (got[id] = url),
  });
  return {
    loader,
    got,
    asked,
    pending,
    setReady(r: boolean) {
      ready = r;
      loader.readyChanged(r);
    },
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('icon loader', () => {
  it('returns at once while the Mac is offline (used to loop forever) and loads on connect', async () => {
    const t = setup(false);
    t.loader.want('com.apple.Safari');
    t.loader.want('com.apple.Music');
    expect(t.asked).toEqual([]);
    t.setReady(true);
    expect(t.asked).toEqual(['com.apple.Safari', 'com.apple.Music']);
    t.pending.splice(0).forEach((f) => f());
    await flush();
    expect(t.got['com.apple.Safari']).toBe('icon:com.apple.Safari');
  });

  it('asks at most two at a time and never twice for one app', async () => {
    const t = setup(true);
    for (const id of ['a', 'b', 'c', 'a']) t.loader.want(id);
    expect(t.asked).toEqual(['a', 'b']);
    t.pending.splice(0).forEach((f) => f());
    await flush();
    expect(t.asked).toEqual(['a', 'b', 'c']);
    t.pending.splice(0).forEach((f) => f());
    await flush();
    expect(Object.keys(t.got).sort()).toEqual(['a', 'b', 'c']);
  });

  it('a failed request leaves the placeholder and keeps going', async () => {
    const got: Record<string, string | null> = {};
    const l = createIconLoader({
      ready: () => true,
      has: (id) => id in got,
      fetch: (id) => (id === 'bad' ? Promise.reject(new Error('x')) : Promise.resolve('ok')),
      set: (id, url) => (got[id] = url),
    });
    l.want('bad');
    l.want('good');
    await flush();
    expect(got).toEqual({ bad: null, good: 'ok' });
  });
});
