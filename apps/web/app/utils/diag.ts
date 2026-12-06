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
