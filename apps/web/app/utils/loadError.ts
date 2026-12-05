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
