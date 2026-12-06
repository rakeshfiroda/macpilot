import { afterEach, describe, expect, it, vi } from 'vitest';
import { Coalescer } from '../../app/utils/coalescer';

describe('Coalescer default timers', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calls setTimeout and clearTimeout on the global object, as Safari requires', () => {
    const thisOf: unknown[] = [];
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(function (this: unknown, ...a) {
      thisOf.push(this);
      return realSet(...(a as Parameters<typeof setTimeout>));
    } as typeof setTimeout);
    vi.spyOn(globalThis, 'clearTimeout').mockImplementation(function (this: unknown, t) {
      thisOf.push(this);
      return realClear(t);
    } as typeof clearTimeout);

    const sent: number[] = [];
    const c = new Coalescer<number>((v) => sent.push(v), 150);
    c.update(1); // sent at once
    c.update(2); // scheduled
    c.commit(3); // cancels the schedule, sends 3
    expect(sent).toEqual([1, 3]);
    expect(thisOf.length).toBe(2);
    for (const t of thisOf) expect(t === globalThis || t === undefined).toBe(true);
    expect(thisOf.some((t) => t instanceof Coalescer)).toBe(false);
  });
});
