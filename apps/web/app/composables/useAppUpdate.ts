/**
 * Is this the latest MacPilot? Asks the server which build is live (not the service worker, which
 * can miss an update), and updates on request: removes the saved copy of the app (worker and
 * caches; sign-in and settings stay) and loads the live build fresh.
 */
import { CURRENT_BUILD, isNewer, type BuildInfo } from '~/utils/build';

type Status = 'idle' | 'checking' | 'current' | 'available' | 'error' | 'updating';

const status = ref<Status>('idle');
const latest = shallowRef<BuildInfo | null>(null);
const checkedAt = ref<number | null>(null);
let started = false;
const UPDATE_PARAM = '_mpv';

async function check() {
  if (status.value === 'updating' || status.value === 'checking') return;
  status.value = 'checking';
  try {
    const res = await fetch(`/api/v1/version?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const b = (await res.json()) as BuildInfo;
    if (typeof b?.sha !== 'string' || typeof b?.time !== 'string') throw new Error('bad reply');
    latest.value = b;
    status.value = isNewer(b) ? 'available' : 'current';
  } catch {
    status.value = 'error';
  }
  checkedAt.value = Date.now();
}

async function updateNow() {
  status.value = 'updating';
  crumb(`update: ${CURRENT_BUILD.sha} → ${latest.value?.sha ?? '?'}`);
  try {
    if ('serviceWorker' in navigator)
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
  } catch {
    /* still reload: the address below skips any saved copy */
  }
  // A new address, so no browser cache can answer with the old page.
  const url = new URL(window.location.href);
  url.searchParams.set(UPDATE_PARAM, `${latest.value?.sha ?? 'x'}-${Date.now().toString(36)}`);
  window.location.replace(url.toString());
}

/** Called once by plugins/pwa.client.ts. */
export function startAppUpdate() {
  if (started) return;
  started = true;
  // Tidy the address after an update (once the first screen has opened).
  const nuxtApp = useNuxtApp();
  const router = useRouter();
  let tidied = false;
  nuxtApp.hook('page:finish', () => {
    if (tidied) return;
    tidied = true;
    const q = router.currentRoute.value.query;
    if (!(UPDATE_PARAM in q)) return;
    const { [UPDATE_PARAM]: _drop, ...rest } = q;
    void router.replace({ path: router.currentRoute.value.path, query: rest });
  });
  void check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - (checkedAt.value ?? 0) > 60_000)
      void check();
  });
  setInterval(() => document.visibilityState === 'visible' && void check(), 10 * 60_000);
}

export function useAppUpdate() {
  return {
    current: CURRENT_BUILD,
    latest: readonly(latest),
    status: readonly(status),
    checkedAt: readonly(checkedAt),
    check,
    updateNow,
  };
}
