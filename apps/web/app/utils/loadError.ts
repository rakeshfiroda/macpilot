/**
 * A screen that cannot load must say so instead of loading forever (see plugins/loadError).
 */
export interface LoadFailure {
  title: string;
  detail: string;
  path: string;
}

export const LOAD_TIMEOUT_MS = 12_000;

export const useLoadFailure = () => useState<LoadFailure | null>('mp:loadFailure', () => null);

/** Short, data-free description of an error for the notice. */
export function describeError(e: unknown): string {
  return (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 300);
}

/**
 * Whether a Vue error stops a screen from appearing: thrown in setup or while rendering (named in
 * development, error-reference codes 0 and 1 in production builds).
 */
export function blocksScreen(info: string): boolean {
  return /setup function|render function|#runtime-[01]$/.test(info);
}

/** " at file:line" of the first frame in MacPilot's own code (no data, just the location). */
export function stackFrame(e: unknown): string {
  const stack = e instanceof Error ? (e.stack ?? '') : '';
  const line = stack.split('\n').find((l) => l.includes('/_nuxt/'));
  const m = line?.match(/\/_nuxt\/[^\s)]+/);
  return m ? ` at ${m[0]}` : '';
}

/** Drops this app's offline cache and reloads at `path`, so every file comes fresh. */
export async function reloadFresh(path: string) {
  try {
    if ('caches' in window)
      for (const k of await caches.keys()) if (k.startsWith('mp-')) await caches.delete(k);
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update().catch(() => {});
  } catch {
    // Reload anyway.
  }
  window.location.assign(path);
}
