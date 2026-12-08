import { describe, expect, it } from 'vitest';
import { sceneProblems } from '@macpilot/protocol';
import {
  SCENE_TEMPLATES,
  STEP_KINDS,
  cleanSchedule,
  daysText,
  newStep,
  sceneSummary,
  stepText,
  triggerText,
  type Schedule,
} from '../../app/utils/automation';
import { WIDGETS, defaultPrefs, normalizePrefs } from '../../app/utils/prefs';
import { COMMAND_ICONS, COMMAND_LABELS } from '../../app/utils/history';
import { moveItem } from '../../app/composables/useDragReorder';

const ID = '11111111-1111-4111-8111-111111111111';

describe('scene steps', () => {
  it('every step kind starts from valid defaults (except ones the person must fill in)', () => {
    for (const k of STEP_KINDS) {
      const step = newStep(k.type);
      const problems = sceneProblems({ id: ID, name: 'x', icon: 'star', steps: [step] });
      const mustFill = ['app', 'outputDevice', 'inputDevice', 'url'].includes(k.editor);
      if (!mustFill) expect(problems, k.type).toEqual([]);
    }
  });
  it('describes steps in plain words', () => {
    expect(stepText({ type: 'audio.output.setVolume', payload: { volume: 20 } })).toBe(
      'Set volume to 20%',
    );
    expect(stepText({ type: 'automation.wait', payload: { seconds: 3 } })).toBe('Wait 3 s');
    expect(
      stepText({ type: 'system.keepAwake', payload: { enabled: true, durationMinutes: 240 } }),
    ).toBe('Remote Access Mode for 4 hours');
    expect(
      stepText({ type: 'apps.launch', payload: { bundleId: 'com.apple.Safari' } }, () => 'Safari'),
    ).toBe('Open Safari');
    expect(stepText({ type: 'apps.quit', payload: { bundleId: 'com.apple.Notes' } })).toBe(
      'Quit Notes',
    );
    expect(stepText({ type: 'system.openURL', payload: { url: 'https://example.com/a' } })).toBe(
      'Open example.com',
    );
  });
  it('summarises a scene without waits and counts the rest', () => {
    const s = {
      steps: [
        { type: 'media.pause', payload: {} },
        { type: 'automation.wait', payload: { seconds: 2 } },
        { type: 'audio.output.mute', payload: {} },
        { type: 'system.lock', payload: {} },
      ],
    } as Parameters<typeof sceneSummary>[0];
    expect(sceneSummary(s)).toBe('Pause music · Mute sound · +1');
  });
  it('templates are valid scenes', () => {
    for (const t of SCENE_TEMPLATES)
      expect(sceneProblems({ id: ID, name: t.name, icon: t.icon, steps: t.steps })).toEqual([]);
  });
  it('moves an item', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('schedules', () => {
  const base: Schedule = {
    id: ID,
    sceneId: ID,
    enabled: true,
    trigger: { kind: 'time', at: '07:30', days: [5, 1, 2, 3, 4], timeZone: 'Europe/London' },
    missed: 'runOnWake',
    cooldownMinutes: 5,
  };
  it('describes triggers', () => {
    expect(triggerText(base.trigger, undefined, 'en-US')).toBe('Weekdays at 7:30 AM');
    expect(triggerText({ kind: 'battery', batteryBelow: 20 })).toBe('When battery drops below 20%');
    expect(triggerText({ kind: 'charging', charging: false })).toBe('When unplugged');
    expect(triggerText({ kind: 'appLaunched', bundleId: 'us.zoom.xos' }, () => 'Zoom')).toBe(
      'When Zoom opens',
    );
    expect(daysText([0, 6])).toBe('Weekends');
    expect(daysText([])).toBe('Every day');
  });
  it('cleans the payload: only fields for the trigger kind, sorted days, empty conditions dropped', () => {
    const c = cleanSchedule({ ...base, name: '  ', conditions: { mediaPlaying: undefined } });
    expect(c.trigger).toEqual({
      kind: 'time',
      at: '07:30',
      timeZone: 'Europe/London',
      days: [1, 2, 3, 4, 5],
    });
    expect(c.name).toBeUndefined();
    expect(c.conditions).toBeUndefined();
    const ev = cleanSchedule({
      ...base,
      trigger: { kind: 'battery', batteryBelow: 20, at: '07:30', days: [1] },
      conditions: { betweenStart: '22:00' },
    });
    expect(ev.trigger).toEqual({ kind: 'battery', batteryBelow: 20 });
    expect(ev.missed).toBe('skip'); // only time schedules can run on wake
    expect(ev.conditions).toBeUndefined(); // a window needs both ends
  });
  it('every day sends no day list', () => {
    const c = cleanSchedule({ ...base, trigger: { ...base.trigger, days: [0, 1, 2, 3, 4, 5, 6] } });
    expect(c.trigger.days).toBeUndefined();
  });
});

describe('phase 5 widgets and history', () => {
  it('adds the scene and clipboard widgets to older saved layouts, in place', () => {
    expect(WIDGETS).toContain('scenes');
    expect(WIDGETS).toContain('clipboard');
    const old = normalizePrefs({
      widgets: [
        { id: 'favorites', visible: true },
        { id: 'nowPlaying', visible: false },
      ],
    });
    const ids = old.widgets.map((w) => w.id);
    // Scenes are pinned first, whatever the saved order.
    expect(ids[0]).toBe('scenes');
    expect(ids[1]).toBe('favorites');
    expect(old.widgets.find((w) => w.id === 'nowPlaying')?.visible).toBe(false);
    expect(defaultPrefs().widgets.map((w) => w.id)).toEqual([...WIDGETS]);
  });
  it('labels and icons the new commands', () => {
    for (const t of [
      'automation.execute',
      'automation.saveScene',
      'automation.saveSchedule',
      'clipboard.write',
      'clipboard.read',
      'system.openURL',
    ]) {
      expect(COMMAND_LABELS[t], t).toBeTruthy();
      expect(COMMAND_ICONS[t], t).toBeTruthy();
    }
  });
});

describe('screen load errors', () => {
  it('only setup and render errors block a screen', async () => {
    const { blocksScreen, stackFrame } = await import('../../app/utils/loadError');
    expect(blocksScreen('https://vuejs.org/error-reference/#runtime-0')).toBe(true);
    expect(blocksScreen('https://vuejs.org/error-reference/#runtime-1')).toBe(true);
    expect(blocksScreen('setup function')).toBe(true);
    expect(blocksScreen('https://vuejs.org/error-reference/#runtime-5')).toBe(false); // event handler
    expect(blocksScreen('https://vuejs.org/error-reference/#runtime-10')).toBe(false);
    const e = new Error('x');
    e.stack = 'Error: x\n    at f (https://a.app/_nuxt/Ab12.js:3:40)\n    at g (other.js:1:1)';
    expect(stackFrame(e)).toBe(' at /_nuxt/Ab12.js:3:40');
    expect(stackFrame('nope')).toBe('');
  });
});

describe('onceIn', async () => {
  const { onceIn } = await import('../../app/utils/automation');
  it('rounds up to the next whole minute, across midnight', () => {
    expect(onceIn(5, new Date(2026, 11, 6, 21, 3, 20))).toEqual({
      date: '2026-12-06',
      at: '21:09',
    });
    expect(onceIn(2, new Date(2026, 11, 6, 21, 3, 0))).toEqual({ date: '2026-12-06', at: '21:05' });
    expect(onceIn(60, new Date(2026, 11, 31, 23, 30, 1))).toEqual({
      date: '2027-01-01',
      at: '00:31',
    });
  });
});

describe('cleanScene', async () => {
  const { cleanScene } = await import('../../app/utils/automation');
  const { validators } = await import('@macpilot/protocol');
  it('drops fields the Mac adds, so an edited scene passes the Mac’s payload check', () => {
    // As automation.list returns it: with updatedAt (the cause of "rejected by the Mac").
    const fromMac = {
      id: '11111111-2222-4333-8444-555555555555',
      name: ' Focus ',
      icon: 'moon',
      updatedAt: 1796317200000,
      steps: [
        { type: 'audio.output.setVolume', payload: { volume: 30 } },
        { type: 'automation.wait', payload: { seconds: 5 }, continueOnError: true },
        { type: 'apps.launch', payload: { bundleId: 'com.apple.Safari' } },
      ],
    } as never;
    const check = validators.payload_automation_saveScene;
    expect(check({ scene: fromMac, baseRevision: 3 })).toBe(false);
    const clean = cleanScene(fromMac);
    expect(check({ scene: clean, baseRevision: 3 })).toBe(true);
    expect(clean.name).toBe('Focus');
    expect(clean.steps[1]).toEqual({
      type: 'automation.wait',
      payload: { seconds: 5 },
      continueOnError: true,
    });
  });
});

describe('Game Mode', async () => {
  const { gameModeScenes, hasGameMode, cleanScene, stepText, GAME_MODE_NAME } =
    await import('../../app/utils/automation');
  const { validators } = await import('@macpilot/protocol');

  it('saves two scenes the Mac accepts, with the gamepad or the bolt for older Macs', () => {
    for (const icon of ['gamepad', 'bolt'] as const) {
      const scenes = gameModeScenes(icon);
      expect(scenes.map((s) => s.name)).toEqual(['Game Mode', 'Game Mode Off']);
      for (const s of scenes) {
        expect(s.icon).toBe(icon);
        expect(
          validators.payload_automation_saveScene({ scene: cleanScene(s), baseRevision: 0 }),
        ).toBe(true);
        expect(sceneProblems(s)).toEqual([]);
      }
    }
    expect(new Set(gameModeScenes().map((s) => s.id)).size).toBe(2);
  });

  it('falls back to a fixed volume on a Mac app from before the remembered volume', () => {
    const [on, off] = gameModeScenes('bolt', undefined, true);
    expect(on!.steps.some((s) => s.type.startsWith('audio.output.saveVolume'))).toBe(false);
    expect(off!.steps.at(-1)).toEqual({
      type: 'audio.output.setVolume',
      payload: { volume: 50 },
    });
    for (const s of [on!, off!]) expect(sceneProblems(s)).toEqual([]);
  });

  it('does what the user asked: remembers the volume, quits Chrome, Claude and VS Code, opens Steam, volume 90%, and puts the volume back', () => {
    const [on, off] = gameModeScenes();
    expect(on!.steps.map((s) => stepText(s))).toEqual([
      'Remember the volume',
      'Quit Google Chrome',
      'Quit Claude',
      'Quit Visual Studio Code',
      'Open Steam',
      expect.stringMatching(/unmute/i),
      expect.stringMatching(/90/),
    ]);
    expect(on!.steps.slice(0, 4).every((s) => s.continueOnError)).toBe(true);
    expect(off!.steps.map((s) => s.type)).toEqual([
      'apps.quit',
      'apps.launch',
      'apps.launch',
      'apps.launch',
      'audio.output.restoreVolume',
    ]);
    expect(stepText(off!.steps.at(-1)!)).toBe('Restore the remembered volume');
  });

  it('is offered until a scene named Game Mode exists', () => {
    expect(hasGameMode([])).toBe(false);
    expect(hasGameMode([{ ...gameModeScenes()[1]! }])).toBe(false);
    expect(
      hasGameMode([{ ...gameModeScenes()[0]!, name: ` ${GAME_MODE_NAME.toLowerCase()} ` }]),
    ).toBe(true);
  });

  it('is a template in the scene editor', () => {
    expect(SCENE_TEMPLATES.map((t) => t.name)).toContain('Game Mode');
  });
});
