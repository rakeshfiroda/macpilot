/**
 * Loads app icons from the Mac, at most two requests at a time. Icons asked for while the Mac is
 * not connected wait in the queue and load once it is (`resume`). Every loop here ends: a worker
 * is counted before it starts and uncounted only when it stops.
 */
export interface IconLoader {
  want(bundleId: string): void;
  /** Call when the Mac connects or disconnects. */
  readyChanged(ready: boolean): void;
}

export function createIconLoader(o: {
  ready: () => boolean;
  has: (bundleId: string) => boolean;
  fetch: (bundleId: string) => Promise<string | null>;
  set: (bundleId: string, dataUrl: string | null) => void;
  max?: number;
}): IconLoader {
  const max = o.max ?? 2;
  let queue: string[] = [];
  const inFlight = new Set<string>();
  let workers = 0;

  async function worker() {
    try {
      while (queue.length && o.ready()) {
        const id = queue.shift()!;
        inFlight.add(id);
        let url: string | null = null;
        try {
          url = await o.fetch(id);
        } catch {
          url = null;
        }
        inFlight.delete(id);
        o.set(id, url);
      }
    } finally {
      workers--;
    }
  }
  function pump() {
    if (!o.ready()) return;
    const start = Math.min(max - workers, queue.length);
    for (let i = 0; i < start; i++) {
      workers++;
      void worker();
    }
  }
  return {
    want(bundleId) {
      if (o.has(bundleId) || inFlight.has(bundleId) || queue.includes(bundleId)) return;
      queue.push(bundleId);
      pump();
    },
    readyChanged(ready) {
      if (ready) pump();
    },
  };
}
