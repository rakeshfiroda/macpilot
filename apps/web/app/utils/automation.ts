/**
 * Scenes and schedules on the phone: the step catalog shown in the editor, plain-language
 * descriptions, and helpers. The Mac re-checks everything (packages/protocol scenes.ts rules).
 */
import type {
  AutomationListResult,
  AutomationSaveSchedulePayload,
  CommandPayloads,
} from '@macpilot/protocol';
import type { Scene, SceneStep, StepType } from '@macpilot/protocol';

export type { Scene, SceneStep, StepType };
export type Schedule = AutomationSaveSchedulePayload['schedule'];
export type Trigger = Schedule['trigger'];
export type ScheduleInfo = AutomationListResult['schedules'][number];
export type RunRecord = AutomationListResult['runs'][number];

export const SCENE_ICONS = [
  'sparkles',
  'moon',
  'sun',
  'cup',
  'music',
  'film',
  'briefcase',
  'code',
  'home',
  'lock',
  'bolt',
  'star',
  'gamepad',
] as const satisfies readonly Scene['icon'][];

export type StepEditor =
  | 'none'
  | 'volume'
  | 'seconds'
  | 'url'
  | 'app'
  | 'direction'
  | 'keepAwake'
  | 'outputDevice'
  | 'inputDevice'
  | 'appearance';

export interface StepKind {
  type: StepType;
  group: 'Sound' | 'Music' | 'Mac' | 'Apps and web' | 'Timing';
  title: string;
  icon: string;
  editor: StepEditor;
  defaults: Record<string, unknown>;
  /** Capability the Mac must report for the step to work. */
  capability?: string;
}

export const STEP_KINDS: readonly StepKind[] = [
  {
    type: 'audio.output.setVolume',
    group: 'Sound',
    title: 'Set volume',
    icon: 'speaker',
    editor: 'volume',
    defaults: { volume: 30 },
    capability: 'audio.output.volume',
  },
  {
    type: 'audio.output.mute',
    group: 'Sound',
    title: 'Mute sound',
    icon: 'speaker-off',
    editor: 'none',
    defaults: {},
    capability: 'audio.output.mute',
  },
  {
    type: 'audio.output.unmute',
    group: 'Sound',
    title: 'Unmute sound',
    icon: 'speaker',
    editor: 'none',
    defaults: {},
    capability: 'audio.output.mute',
  },
  {
    type: 'audio.output.selectDevice',
    group: 'Sound',
    title: 'Switch output',
    icon: 'speaker',
    editor: 'outputDevice',
    defaults: { deviceId: '' },
    capability: 'audio.output.select',
  },
  {
    type: 'audio.output.saveVolume',
    group: 'Sound',
    title: 'Remember the volume',
    icon: 'speaker-save',
    editor: 'none',
    defaults: {},
    capability: 'audio.output.volume',
  },
  {
    type: 'audio.output.restoreVolume',
    group: 'Sound',
    title: 'Restore the remembered volume',
    icon: 'refresh',
    editor: 'none',
    defaults: {},
    capability: 'audio.output.volume',
  },
  {
    type: 'audio.input.setVolume',
    group: 'Sound',
    title: 'Set mic level',
    icon: 'mic',
    editor: 'volume',
    defaults: { volume: 60 },
    capability: 'audio.input.volume',
  },
  {
    type: 'audio.input.mute',
    group: 'Sound',
    title: 'Mute microphone',
    icon: 'mic-off',
    editor: 'none',
    defaults: {},
    capability: 'audio.input.mute',
  },
  {
    type: 'audio.input.unmute',
    group: 'Sound',
    title: 'Unmute microphone',
    icon: 'mic',
    editor: 'none',
    defaults: {},
    capability: 'audio.input.mute',
  },
  {
    type: 'audio.input.selectDevice',
    group: 'Sound',
    title: 'Switch microphone',
    icon: 'mic',
    editor: 'inputDevice',
    defaults: { deviceId: '' },
    capability: 'audio.input.select',
  },
  {
    type: 'media.play',
    group: 'Music',
    title: 'Play music',
    icon: 'play',
    editor: 'none',
    defaults: {},
    capability: 'media.control',
  },
  {
    type: 'media.pause',
    group: 'Music',
    title: 'Pause music',
    icon: 'pause-solid',
    editor: 'none',
    defaults: {},
    capability: 'media.control',
  },
  {
    type: 'media.next',
    group: 'Music',
    title: 'Next song',
    icon: 'next',
    editor: 'none',
    defaults: {},
    capability: 'media.control',
  },
  {
    type: 'media.previous',
    group: 'Music',
    title: 'Previous song',
    icon: 'previous',
    editor: 'none',
    defaults: {},
    capability: 'media.control',
  },
  {
    type: 'media.openPlayer',
    group: 'Music',
    title: 'Open YouTube Music',
    icon: 'music',
    editor: 'none',
    defaults: {},
    capability: 'media.open',
  },
  {
    type: 'system.lock',
    group: 'Mac',
    title: 'Lock screen',
    icon: 'lock',
    editor: 'none',
    defaults: {},
    capability: 'system.lock',
  },
  {
    type: 'display.adjustBrightness',
    group: 'Mac',
    title: 'Brightness',
    icon: 'sun',
    editor: 'direction',
    defaults: { direction: 'down' },
    capability: 'display.brightness',
  },
  {
    type: 'system.setAppearance',
    group: 'Mac',
    title: 'Dark or Light Mode',
    icon: 'appearance',
    editor: 'appearance',
    defaults: { mode: 'dark' },
    capability: 'display.appearance',
  },
  {
    type: 'system.keepAwake',
    group: 'Mac',
    title: 'Remote Access Mode',
    icon: 'cup',
    editor: 'keepAwake',
    defaults: { enabled: true, durationMinutes: 60 },
    capability: 'system.keepAwake',
  },
  {
    type: 'display.sleep',
    group: 'Mac',
    title: 'Turn display off',
    icon: 'display-off',
    editor: 'none',
    defaults: {},
    capability: 'display.sleep',
  },
  {
    type: 'display.wake',
    group: 'Mac',
    title: 'Turn screen on',
    icon: 'display',
    editor: 'none',
    defaults: {},
    capability: 'display.wake',
  },
  {
    type: 'system.sleep',
    group: 'Mac',
    title: 'Sleep',
    icon: 'moon',
    editor: 'none',
    defaults: {},
    capability: 'system.sleep',
  },
  {
    type: 'apps.launch',
    group: 'Apps and web',
    title: 'Open app',
    icon: 'grid',
    editor: 'app',
    defaults: { bundleId: '' },
    capability: 'apps.launch',
  },
  {
    type: 'apps.quit',
    group: 'Apps and web',
    title: 'Quit app',
    icon: 'x',
    editor: 'app',
    defaults: { bundleId: '' },
    capability: 'apps.quit',
  },
  {
    type: 'system.openURL',
    group: 'Apps and web',
    title: 'Open website',
    icon: 'globe',
    editor: 'url',
    defaults: { url: 'https://' },
    capability: 'system.openURL',
  },
  {
    type: 'automation.wait',
    group: 'Timing',
    title: 'Wait',
    icon: 'clock',
    editor: 'seconds',
    defaults: { seconds: 2 },
  },
];

const KIND = new Map(STEP_KINDS.map((k) => [k.type, k]));
export const stepKind = (type: string): StepKind | undefined => KIND.get(type as StepType);

export function newId(): string {
  return crypto.randomUUID();
}

export function newStep(type: StepType): SceneStep {
  const k = KIND.get(type);
  return { type, payload: { ...(k?.defaults ?? {}) } };
}

/** Plain description of one step, e.g. "Set volume to 20%". */
export function stepText(
  step: SceneStep,
  appName?: (bundleId: string) => string | undefined,
): string {
  const p = step.payload as Record<string, unknown>;
  const app = (id: unknown) =>
    (typeof id === 'string' && id
      ? (appName?.(id) ?? GAME_APP_NAMES[id] ?? id.split('.').pop())
      : null) ?? 'an app';
  switch (step.type) {
    case 'audio.output.setVolume':
      return `Set volume to ${p.volume}%`;
    case 'audio.input.setVolume':
      return `Set mic level to ${p.volume}%`;
    case 'display.adjustBrightness':
      return p.direction === 'up' ? 'Brightness up' : 'Brightness down';
    case 'system.keepAwake':
      if (p.enabled !== true) return 'Turn off Remote Access Mode';
      return typeof p.durationMinutes === 'number'
        ? `Remote Access Mode for ${durationText(p.durationMinutes)}`
        : 'Remote Access Mode until turned off';
    case 'apps.launch':
      return `Open ${app(p.bundleId)}`;
    case 'apps.activate':
      return `Switch to ${app(p.bundleId)}`;
    case 'apps.quit':
      return `Quit ${app(p.bundleId)}`;
    case 'system.openURL':
      try {
        return `Open ${new URL(String(p.url)).host || 'website'}`;
      } catch {
        return 'Open website';
      }
    case 'automation.wait':
      return `Wait ${p.seconds} s`;
    case 'system.setAppearance':
      return p.mode === 'light' ? 'Turn on Light Mode' : 'Turn on Dark Mode';
    case 'audio.output.selectDevice':
      return 'Switch sound output';
    case 'audio.input.selectDevice':
      return 'Switch microphone';
    default:
      return stepKind(step.type)?.title ?? step.type;
  }
}

export function durationText(minutes: number): string {
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
  return `${minutes} min`;
}

/** Short summary for a scene tile: "Pause music · Mute sound · +2". */
export function sceneSummary(scene: Pick<Scene, 'steps'>, max = 2): string {
  const visible = scene.steps.filter((s) => s.type !== 'automation.wait');
  const parts = visible.slice(0, max).map((s) => stepText(s));
  if (visible.length > max) parts.push(`+${visible.length - max}`);
  return parts.join(' · ') || 'Waits only';
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function timeText(hhmm: string, locale?: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(2000, 0, 1, h ?? 0, m ?? 0);
  return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

export function daysText(days: readonly number[] | undefined): string {
  const d = [...new Set(days ?? [])].sort();
  if (d.length === 0 || d.length === 7) return 'Every day';
  if (d.join() === '1,2,3,4,5') return 'Weekdays';
  if (d.join() === '0,6') return 'Weekends';
  return d.map((x) => DAY_SHORT[x]).join(', ');
}

/** "Weekdays at 7:30 AM", "When battery drops below 20%", … */
export function triggerText(
  t: Trigger,
  appName?: (bundleId: string) => string | undefined,
  locale?: string,
): string {
  const app = t.bundleId ? (appName?.(t.bundleId) ?? t.bundleId.split('.').pop()) : 'an app';
  switch (t.kind) {
    case 'time': {
      const at = t.at ? timeText(t.at, locale) : '?';
      if (t.date) {
        const [y, m, d] = t.date.split('-').map(Number);
        const day = new Date(y!, (m ?? 1) - 1, d ?? 1).toLocaleDateString(locale, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        return `${day} at ${at}`;
      }
      return `${daysText(t.days)} at ${at}`;
    }
    case 'battery':
      return `When battery drops below ${t.batteryBelow}%`;
    case 'charging':
      return t.charging ? 'When charging starts' : 'When unplugged';
    case 'appLaunched':
      return `When ${app} opens`;
    case 'appQuit':
      return `When ${app} quits`;
    case 'wake':
      return 'When the Mac wakes';
  }
}

export function phoneTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export const RUN_STATUS_TEXT: Record<RunRecord['status'], string> = {
  running: 'Running',
  succeeded: 'Done',
  partial: 'Partly done',
  failed: 'Failed',
  cancelled: 'Stopped',
  skipped: 'Skipped',
};

export const RUN_STATUS_TONE: Record<
  RunRecord['status'],
  'success' | 'warning' | 'danger' | undefined
> = {
  running: undefined,
  succeeded: 'success',
  partial: 'warning',
  failed: 'danger',
  cancelled: undefined,
  skipped: 'warning',
};

const GAME_APPS = {
  chrome: 'com.google.Chrome',
  claude: 'com.anthropic.claudefordesktop',
  vscode: 'com.microsoft.VSCode',
  steam: 'com.valvesoftware.steam',
} as const;

export const GAME_MODE_NAME = 'Game Mode';
export const GAME_MODE_OFF_NAME = 'Game Mode Off';

/**
 * Game Mode and its undo, built from ordinary scene steps. Quitting is a normal Quit (an app with
 * unsaved work may stay open to ask), and an app that is already closed counts as done on the Mac.
 */
export const GAME_MODE_PRESETS: ReadonlyArray<{
  name: string;
  icon: Scene['icon'];
  steps: SceneStep[];
}> = [
  {
    name: GAME_MODE_NAME,
    icon: 'gamepad',
    steps: [
      { type: 'audio.output.saveVolume', payload: {}, continueOnError: true },
      { type: 'apps.quit', payload: { bundleId: GAME_APPS.chrome }, continueOnError: true },
      { type: 'apps.quit', payload: { bundleId: GAME_APPS.claude }, continueOnError: true },
      { type: 'apps.quit', payload: { bundleId: GAME_APPS.vscode }, continueOnError: true },
      { type: 'apps.launch', payload: { bundleId: GAME_APPS.steam } },
      { type: 'audio.output.unmute', payload: {} },
      { type: 'audio.output.setVolume', payload: { volume: 90 } },
    ],
  },
  {
    name: GAME_MODE_OFF_NAME,
    icon: 'gamepad',
    steps: [
      { type: 'apps.quit', payload: { bundleId: GAME_APPS.steam }, continueOnError: true },
      { type: 'apps.launch', payload: { bundleId: GAME_APPS.chrome }, continueOnError: true },
      { type: 'apps.launch', payload: { bundleId: GAME_APPS.claude }, continueOnError: true },
      { type: 'apps.launch', payload: { bundleId: GAME_APPS.vscode }, continueOnError: true },
      { type: 'audio.output.restoreVolume', payload: {} },
    ],
  },
];

/** Steps an older Mac app (before the remembered volume) accepts in place of the new ones. */
export function legacyGameModeSteps(steps: readonly SceneStep[]): SceneStep[] {
  return steps.flatMap((s): SceneStep[] =>
    s.type === 'audio.output.saveVolume'
      ? []
      : s.type === 'audio.output.restoreVolume'
        ? [{ type: 'audio.output.setVolume', payload: { volume: 50 } }]
        : [s],
  );
}

/** Names for the apps in the presets, for when the Mac's app list hasn't loaded. */
export const GAME_APP_NAMES: Record<string, string> = {
  [GAME_APPS.chrome]: 'Google Chrome',
  [GAME_APPS.claude]: 'Claude',
  [GAME_APPS.vscode]: 'Visual Studio Code',
  [GAME_APPS.steam]: 'Steam',
};

export const hasGameMode = (scenes: readonly Scene[]) =>
  scenes.some((s) => s.name.trim().toLowerCase() === GAME_MODE_NAME.toLowerCase());

/** The presets as scenes to save; `icon` lets an older Mac that lacks the gamepad get a bolt. */
export function gameModeScenes(
  icon: Scene['icon'] = 'gamepad',
  makeId: () => string = newId,
  legacy = false,
): Scene[] {
  return GAME_MODE_PRESETS.map((p) => ({
    id: makeId(),
    name: p.name,
    icon,
    steps: (legacy ? legacyGameModeSteps(p.steps) : p.steps).map((st) => ({
      ...st,
      payload: { ...st.payload },
    })),
  }));
}

/** Empty templates the editor starts from (the person changes them freely). */
export const SCENE_TEMPLATES: ReadonlyArray<{
  name: string;
  icon: Scene['icon'];
  steps: SceneStep[];
}> = [
  {
    name: 'Good Night',
    icon: 'moon',
    steps: [
      { type: 'media.pause', payload: {} },
      { type: 'audio.output.mute', payload: {} },
      { type: 'system.sleep', payload: {} },
    ],
  },
  {
    name: 'Meeting',
    icon: 'briefcase',
    steps: [
      { type: 'media.pause', payload: {} },
      { type: 'audio.input.unmute', payload: {} },
      { type: 'audio.output.setVolume', payload: { volume: 50 } },
    ],
  },
  {
    name: 'Leaving',
    icon: 'home',
    steps: [
      { type: 'media.pause', payload: {} },
      { type: 'system.keepAwake', payload: { enabled: true, durationMinutes: 240 } },
      { type: 'system.lock', payload: {} },
    ],
  },
  ...GAME_MODE_PRESETS,
];

/** Payload for automation.saveSchedule with optional fields removed (the schema is strict). */
/**
 * Only the fields `automation.saveScene` accepts. A scene read back from the Mac carries extra
 * fields (such as `updatedAt`), and the Mac's strict payload check refuses unknown fields.
 */
export function cleanScene(scene: Scene): Scene {
  return {
    id: scene.id,
    name: scene.name.trim(),
    icon: scene.icon,
    steps: scene.steps.map((st) => {
      const out: SceneStep = { type: st.type, payload: { ...(st.payload ?? {}) } };
      if (typeof st.continueOnError === 'boolean') out.continueOnError = st.continueOnError;
      return out;
    }),
  };
}

export function cleanSchedule(s: Schedule): Schedule {
  const t: Trigger = { kind: s.trigger.kind };
  const src = s.trigger;
  if (src.kind === 'time') {
    t.at = src.at;
    t.timeZone = src.timeZone;
    if (src.date) t.date = src.date;
    else if (src.days?.length && src.days.length < 7) t.days = [...src.days].sort();
  }
  if (src.kind === 'battery') t.batteryBelow = src.batteryBelow;
  if (src.kind === 'charging') t.charging = src.charging;
  if (src.kind === 'appLaunched' || src.kind === 'appQuit') t.bundleId = src.bundleId;
  const out: Schedule = {
    id: s.id,
    sceneId: s.sceneId,
    enabled: s.enabled,
    trigger: t,
    missed: src.kind === 'time' ? s.missed : 'skip',
    cooldownMinutes: s.cooldownMinutes,
  };
  if (s.name?.trim()) out.name = s.name.trim().slice(0, 40);
  const c = s.conditions ?? {};
  const cond: NonNullable<Schedule['conditions']> = {};
  if (c.onlyWhileCharging) cond.onlyWhileCharging = true;
  if (c.minBattery) cond.minBattery = c.minBattery;
  if (c.betweenStart && c.betweenEnd) {
    cond.betweenStart = c.betweenStart;
    cond.betweenEnd = c.betweenEnd;
  }
  if (c.appRunning) cond.appRunning = c.appRunning;
  if (c.mediaPlaying !== undefined) cond.mediaPlaying = c.mediaPlaying;
  if (Object.keys(cond).length) out.conditions = cond;
  return out;
}

export type SaveScenePayload = CommandPayloads['automation.saveScene'];

/**
 * "Once, in N minutes": the phone's local date and time (HH:MM) at least `minutes` from `now`,
 * rounded up to the next whole minute (a schedule fires on the minute).
 */
export function onceIn(minutes: number, now: Date = new Date()): { date: string; at: string } {
  const d = new Date(now.getTime() + minutes * 60_000);
  if (d.getSeconds() || d.getMilliseconds()) d.setMinutes(d.getMinutes() + 1, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    at: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}
