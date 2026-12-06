import { describeError } from './loadError';

/**
 * A short step log kept on this phone, so a screen that hangs or freezes can be diagnosed
 * afterwards at /diag. Written synchronously, so it survives a frozen or killed page.
 * Holds only step names, screen paths with ids removed and error text: never state, names,
 * tokens or command payloads.
 */
export const DIAG_KEY = 'mp:diag';
export const DIAG_BEAT_KEY = 'mp:diag:beat';
const MAX = 80;

/** Screen path with ids replaced, e.g. /devices/:id/media. */
export function maskPath(path: string): string {
  return path
    .split('?')[0]!
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');
}

export function crumb(step: string, storage: Storage | undefined = globalThis.localStorage) {
  if (!storage) return;
  try {
    const list = JSON.parse(storage.getItem(DIAG_KEY) ?? '[]') as [number, string][];
    list.push([Date.now(), step.slice(0, 300)]);
    storage.setItem(DIAG_KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* storage full or unavailable: the app works without the log */
  }
}

/** The last few steps, for an error notice. */
export function lastCrumbs(n = 4, storage: Storage | undefined = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(DIAG_KEY) ?? '[]') as [number, string][];
    return list.slice(-n).map(([, s]) => s);
  } catch {
    return [];
  }
}

/** Time of day in the phone's time zone, to the millisecond: 18:42:17.300. */
export function clock(t: number): string {
  const d = new Date(t);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}
const time = clock;

/** The step log as text, for /diag and the error screens (newest last). */
export function diagText(n = 80, storage: Storage | undefined = globalThis.localStorage): string {
  let list: [number, string][] = [];
  let beat = 0;
  try {
    list = JSON.parse(storage?.getItem(DIAG_KEY) ?? '[]') as [number, string][];
    beat = Number(storage?.getItem(DIAG_BEAT_KEY) ?? 0);
  } catch {
    /* damaged: show what we can */
  }
  const lines = list.slice(-n).map(([t, s]) => `${time(t)}  ${s}`);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  lines.push(
    '',
    `last heartbeat: ${beat ? time(beat) : 'none'}`,
    `now: ${time(Date.now())}`,
    `times are local${zone ? ` (${zone})` : ''}`,
  );
  return lines.join('\n');
}

/** What the service worker recorded (see server/routes/sw.js.ts), or a note why there is none. */
export async function workerLogText(): Promise<string> {
  try {
    if (!globalThis.caches) return 'worker log: not available in this browser';
    const res = await caches.match('/__mp-sw-log');
    if (!res) return 'worker log: empty';
    const list = (await res.json()) as [number, string][];
    return ['worker log:', ...list.map(([t, s]) => `${time(t)}  ${s}`)].join('\n');
  } catch (e) {
    return `worker log: unreadable (${describeError(e)})`;
  }
}

/**
 * Screen guard: set while a screen is open but hasn't yet stayed up for a few seconds. If the page
 * freezes or is killed in that time, the guard is still there at the next start, so the app opens
 * the step log instead of the same screen (Safari reopens the last address after a crash).
 * Kept only on this phone; never written to the log.
 */
export const DIAG_GUARD_KEY = 'mp:diag:guard';

export function armScreenGuard(
  path: string,
  storage: Storage | undefined = globalThis.localStorage,
) {
  try {
    storage?.setItem(DIAG_GUARD_KEY, JSON.stringify({ path, t: Date.now() }));
  } catch {
    /* ignore */
  }
}

export function disarmScreenGuard(storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(DIAG_GUARD_KEY);
  } catch {
    /* ignore */
  }
}

/** The screen that stopped the previous page, once (the guard is removed). */
export function takeStoppedScreen(
  storage: Storage | undefined = globalThis.localStorage,
): string | null {
  try {
    const raw = storage?.getItem(DIAG_GUARD_KEY);
    if (!raw) return null;
    storage?.removeItem(DIAG_GUARD_KEY);
    const { path } = JSON.parse(raw) as { path?: unknown };
    return typeof path === 'string' && /^\/devices\/[\w-]+(\/[\w-]*)*$/.test(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * Step-by-step mode for the Mac screen: after it froze the page, the next visit adds its cards one
 * at a time and logs each, so the step log names the part that freezes (see pages/devices/[id]).
 */
export const DIAG_STEPS_KEY = 'mp:diag:steps';

export function setStepMode(on: boolean, storage: Storage | undefined = globalThis.localStorage) {
  try {
    if (on) storage?.setItem(DIAG_STEPS_KEY, '1');
    else storage?.removeItem(DIAG_STEPS_KEY);
  } catch {
    /* ignore */
  }
}

export function stepModeOn(storage: Storage | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(DIAG_STEPS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Waits for the next `n` animation frames, then `ms` more. */
export function settle(n = 2, ms = 150): Promise<void> {
  return new Promise((resolve) => {
    const frame = (left: number) =>
      left <= 0 ? setTimeout(resolve, ms) : requestAnimationFrame(() => frame(left - 1));
    frame(n);
  });
}
