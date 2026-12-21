import { describe, expect, it } from 'vitest';
import type { DeviceState } from '@macpilot/protocol';
import { createSpring, project, rubberband } from '../../app/utils/spring';
import { HeldValue } from '../../app/utils/heldValue';
import { defaultPrefs, normalizePrefs } from '../../app/utils/prefs';
import { favoriteAction } from '../../app/utils/favorites';

/** A spring on a fake clock: run() advances frames until it rests (or a frame limit). */
function harness(initial: number, opts: { damping?: number; reduced?: boolean } = {}) {
  let t = 0;
  let queued: ((t: number) => void) | null = null;
  const values: number[] = [];
  let rested = 0;
  const s = createSpring(initial, {
    response: 0.3,
    damping: opts.damping ?? 1,
    onUpdate: (v) => values.push(v),
    onRest: () => rested++,
    now: () => t,
    raf: (cb) => ((queued = cb), 1),
    caf: () => (queued = null),
    reducedMotion: () => opts.reduced === true,
  });
  function frames(n: number) {
    for (let i = 0; i < n && queued; i++) {
      t += 16;
      const cb = queued;
      queued = null;
      cb(t);
    }
  }
  return { s, values, frames, rested: () => rested };
}

describe('spring', () => {
  it('settles exactly at the target', () => {
    const h = harness(0);
    h.s.to(100);
    h.frames(200);
    expect(h.s.value).toBe(100);
    expect(h.s.moving).toBe(false);
    expect(h.rested()).toBe(1);
    // Critically damped: never overshoots.
    expect(Math.max(...h.values)).toBeLessThanOrEqual(100);
  });
  it('re-targets mid-flight from the current value and velocity (no jump)', () => {
    const h = harness(0);
    h.s.to(100);
    h.frames(5);
    const before = h.s.value;
    const v = h.s.velocity;
    expect(before).toBeGreaterThan(0);
    expect(v).toBeGreaterThan(0);
    h.s.to(0);
    h.frames(1);
    // Keeps moving the same way for a moment (velocity carried), and starts from where it was.
    expect(Math.abs(h.s.value - before)).toBeLessThan(10);
    h.frames(300);
    expect(h.s.value).toBe(0);
  });
  it('overshoots a little with damping below 1', () => {
    const h = harness(0, { damping: 0.6 });
    h.s.to(100);
    h.frames(300);
    expect(Math.max(...h.values)).toBeGreaterThan(100);
    expect(h.s.value).toBe(100);
  });
  it('jumps under reduced motion', () => {
    const h = harness(0, { reduced: true });
    h.s.to(40);
    expect(h.s.value).toBe(40);
    expect(h.s.moving).toBe(false);
  });
  it('rubber band resists more the further you pull and stays below the size', () => {
    const a = rubberband(50, 300);
    const b = rubberband(500, 300);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeLessThan(300);
    expect(b / 500).toBeLessThan(a / 50);
    expect(rubberband(-50, 300)).toBeCloseTo(-a);
  });
  it('projects a flick in its direction', () => {
    expect(project(1000)).toBeGreaterThan(0);
    expect(project(-1000)).toBeLessThan(0);
  });
});

describe('held slider value (no snap-back)', () => {
  function setup() {
    let t = 0;
    const h = new HeldValue(undefined, () => t);
    return { h, advance: (ms: number) => (t += ms) };
  }
  it('never releases while the finger is down, even when earlier commands finish', () => {
    const { h } = setup();
    h.update(30);
    const s1 = h.sent();
    h.update(40);
    h.result(s1, { ok: true, stateRevision: 5 });
    h.state(5, 30); // the Mac confirmed the first, older value
    expect(h.local).toBe(40);
    h.update(55);
    expect(h.local).toBe(55);
  });
  it('after release, an earlier command finishing does not release the hold', () => {
    const { h } = setup();
    h.update(30);
    const s1 = h.sent();
    h.update(60);
    const s2 = h.sent();
    h.commit(60);
    h.result(s1, { ok: true, stateRevision: 7 });
    h.state(7, 30);
    expect(h.local).toBe(60); // still showing what the person set
    h.result(s2, { ok: true, stateRevision: 8 });
    expect(h.local).toBe(60); // waiting for the state to catch up
    h.state(8, 60);
    expect(h.local).toBeNull(); // released onto the Mac's confirmed value: no jump
  });
  it('releases when the final value was already sent (nothing new on commit)', () => {
    const { h } = setup();
    h.update(50);
    const s1 = h.sent();
    h.commit(50);
    expect(h.local).toBe(50);
    h.result(s1, { ok: true, stateRevision: 3 });
    h.state(3, 50);
    expect(h.local).toBeNull();
  });
  it('releases when the confirmed value matches within 1 after the result', () => {
    const { h } = setup();
    h.update(50);
    const s1 = h.sent();
    h.commit(50);
    h.result(s1, { ok: true, stateRevision: 9 });
    h.state(8, 49);
    expect(h.local).toBeNull();
  });
  it('a failure releases at once and keeps the error', () => {
    const { h } = setup();
    h.update(80);
    const s1 = h.sent();
    h.commit(80);
    h.result(s1, { ok: false, error: 'Mac is busy' });
    expect(h.local).toBeNull();
    expect(h.error).toBe('Mac is busy');
  });
  it('releases 3 s after the final result if the state never arrives', () => {
    const { h, advance } = setup();
    h.update(20);
    const s1 = h.sent();
    h.commit(20);
    h.result(s1, { ok: true, stateRevision: 100 });
    h.tick();
    expect(h.local).toBe(20);
    advance(3000);
    h.tick();
    expect(h.local).toBeNull();
  });
  it('a commit without any send (keyboard on an unknown value) releases', () => {
    const { h } = setup();
    h.commit(10);
    expect(h.local).toBeNull();
  });
});

describe('mic mute favorite', () => {
  it('is in the default favorites and added once to older saved layouts', () => {
    expect(defaultPrefs().favoriteActions).toContain('micMute');
    const old = normalizePrefs({ favoriteActions: ['lock', 'next'] });
    expect(old.favoriteActions).toEqual(['lock', 'next', 'micMute']);
    // Removed by the person after it was offered: stays removed.
    const removed = normalizePrefs({ favoriteActions: ['lock'], knownActions: old.knownActions });
    expect(removed.favoriteActions).toEqual(['lock']);
  });
  it('names the action from the Mac state and uses the input mute capability', () => {
    const on: DeviceState = { audio: { input: { muted: false } } } as DeviceState;
    const off: DeviceState = { audio: { input: { muted: true } } } as DeviceState;
    expect(favoriteAction('micMute', on)).toMatchObject({
      label: 'Mute Mic',
      icon: 'mic',
      capability: 'audio.input.mute',
    });
    expect(favoriteAction('micMute', off)).toMatchObject({ label: 'Unmute Mic', icon: 'mic-off' });
  });
});

describe('Screen On', () => {
  it('is a favorite that is not added to saved layouts by itself', () => {
    expect(favoriteAction('screenOn', {})).toEqual({
      label: 'Screen On',
      icon: 'display',
      capability: 'display.wake',
    });
    expect(normalizePrefs({ favoriteActions: ['lock'] }).favoriteActions).not.toContain('screenOn');
  });
  it('is a scene step the Mac accepts, with a history label and icon', async () => {
    const { STEP_KINDS } = await import('../../app/utils/automation');
    const { COMMAND_LABELS, COMMAND_ICONS } = await import('../../app/utils/history');
    const { validators } = await import('@macpilot/protocol');
    expect(STEP_KINDS.some((k) => k.type === 'display.wake')).toBe(true);
    expect(COMMAND_LABELS['display.wake']).toBe('Screen on');
    expect(COMMAND_ICONS['display.wake']).toBe('display');
    expect(validators.payload_display_wake({})).toBe(true);
    expect(validators.payload_display_wake({ force: true })).toBe(false);
  });
});
