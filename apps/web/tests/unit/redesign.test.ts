import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG as CATALOG } from '@macpilot/protocol';
import { setupSteps, addRecent } from '../../app/utils/media';
import {
  COMMAND_ICONS,
  COMMAND_LABELS,
  HISTORY_HIDDEN,
  groupByDay,
  isSlow,
} from '../../app/utils/history';
import { batteryTimeText, seriesStats } from '../../app/utils/monitor';
import { fingerprintGroups } from '../../app/utils/pairing';

describe('music setup checklist', () => {
  it('marks the steps before the missing one done', () => {
    expect(setupSteps({ kind: 'update' }).map((s) => s.done)).toEqual([false, false, false, false]);
    expect(setupSteps({ kind: 'chrome', installed: true }).map((s) => s.done)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(setupSteps({ kind: 'extension' }).map((s) => s.done)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(setupSteps({ kind: 'player' }).map((s) => s.done)).toEqual([true, true, true, false]);
    expect(setupSteps({ kind: 'ready' }).every((s) => s.done)).toBe(true);
  });
  it('names the sign-in step when signed out', () => {
    const steps = setupSteps({ kind: 'signed_out' });
    expect(steps[3]).toEqual({ label: 'Sign in to YouTube Music', done: false });
  });
});

describe('recent searches', () => {
  it('puts the newest first, drops duplicates case-insensitively and keeps 10', () => {
    let list: string[] = [];
    for (let i = 0; i < 12; i++) list = addRecent(list, `q${i}`);
    expect(list).toHaveLength(10);
    expect(list[0]).toBe('q11');
    expect(addRecent(['Daft Punk', 'x'], 'daft punk ')).toEqual(['daft punk', 'x']);
    expect(addRecent(['a'], '   ')).toEqual(['a']);
  });
});

describe('activity', () => {
  it('has an icon and a label for every command a person can send', () => {
    const visible = Object.keys(CATALOG).filter((t) => !HISTORY_HIDDEN.has(t));
    const missing = visible.filter((t) => !COMMAND_ICONS[t] || !COMMAND_LABELS[t]);
    expect(missing).toEqual([]);
  });
  it('groups by local day: Today, Yesterday, then dates', () => {
    const now = new Date(2026, 11, 5, 15, 0).getTime();
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const groups = groupByDay(
      [{ at: at(5, 9) }, { at: at(5, 1) }, { at: at(4, 23) }, { at: at(1, 12) }],
      now,
    );
    expect(
      groups.map((g) => [
        g.label.startsWith('Today') || g.label.startsWith('Yesterday') ? g.label : 'date',
        g.items.length,
      ]),
    ).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      ['date', 1],
    ]);
  });
  it('calls an answer slow only past twice the typical time', () => {
    expect(isSlow(300, 140)).toBe(true);
    expect(isSlow(280, 140)).toBe(false);
    expect(isSlow(5000, null)).toBe(false);
  });
});

describe('battery text', () => {
  it('uses only the Mac estimate', () => {
    expect(batteryTimeText(null)).toBeNull();
    expect(batteryTimeText({ percent: 50, charging: false, pluggedIn: false })).toBeNull();
    expect(
      batteryTimeText({ percent: 50, charging: false, pluggedIn: false, minutesRemaining: 135 }),
    ).toBe('About 2 h 15 min left');
    expect(
      batteryTimeText({ percent: 80, charging: true, pluggedIn: true, minutesRemaining: 40 }),
    ).toBe('Full in about 40 min');
    expect(batteryTimeText({ percent: 80, charging: true, pluggedIn: true })).toBe('Charging');
    expect(batteryTimeText({ percent: 100, charging: true, pluggedIn: true })).toBe(
      'Fully charged',
    );
  });
  it('summarises a series', () => {
    expect(seriesStats([])).toBeNull();
    expect(seriesStats([10, 20, 31])).toEqual({ avg: 20, peak: 31 });
  });
});

describe('pairing fingerprint', () => {
  it('splits into its groups', () => {
    expect(fingerprintGroups('AB12-CD34-EF56')).toEqual(['AB12', 'CD34', 'EF56']);
    expect(fingerprintGroups('ab12cd34ef56')).toEqual(['ab12', 'cd34', 'ef56']);
  });
});
