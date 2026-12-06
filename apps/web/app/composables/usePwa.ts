/** Service worker, update and install state, shared app-wide (client-only app). */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const updateReady = ref(false);
const workerState = ref<'unsupported' | 'registering' | 'active' | 'failed' | 'off'>('off');
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
const installEvent = shallowRef<InstallPromptEvent | null>(null);
const installDismissed = ref(false);
let registration: ServiceWorkerRegistration | null = null;
let reloading = false;
/** Set when the person tapped Reload while a worker was waiting. */
let applying = false;

const DISMISS_KEY = 'mp:install-dismissed';

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true;
}

/** Called once by plugins/pwa.client.ts. */
export function startPwa() {
  installDismissed.value = localStorage.getItem(DISMISS_KEY) === '1';
  window.addEventListener('online', () => (online.value = true));
  window.addEventListener('offline', () => (online.value = false));
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent.value = e as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => (installEvent.value = null));

  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    workerState.value = 'unsupported';
    return;
  }
  workerState.value = 'registering';
  const watchWaiting = (reg: ServiceWorkerRegistration) => {
    // A waiting worker while another controls the page is an update (not the first install).
    if (reg.waiting && navigator.serviceWorker.controller) updateReady.value = true;
  };
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      registration = reg;
      workerState.value = 'active';
      watchWaiting(reg);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => w.state === 'installed' && watchWaiting(reg));
      });
    })
    .catch(() => (workerState.value = 'failed'));
  // A new worker asks open pages whether their app is running; one that does not answer is
  // stuck on an old copy of the page and gets reloaded by the worker.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'MP_PING')
      (e.source as ServiceWorker | null)?.postMessage({ type: 'MP_ALIVE' });
  });
  navigator.serviceWorker.startMessages();
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloading && applying) {
      reloading = true;
      window.location.reload();
      return;
    }
    // A new build took over this page (the worker activates at once): offer Reload.
    if (hadController) updateReady.value = true;
    hadController = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void registration?.update().catch(() => {});
  });
}

export function usePwa() {
  return {
    online: readonly(online),
    updateReady: readonly(updateReady),
    workerState: readonly(workerState),
    standalone: computed(() => isStandalone()),
    /** iOS Safari has no install prompt; it needs Share › Add to Home Screen. */
    iosInstallable: computed(
      () =>
        typeof navigator !== 'undefined' &&
        (navigator as Navigator & { standalone?: boolean }).standalone === false,
    ),
    canPrompt: computed(() => installEvent.value !== null),
    installDismissed: readonly(installDismissed),
    async install() {
      const e = installEvent.value;
      if (!e) return;
      await e.prompt();
      await e.userChoice.catch(() => null);
      installEvent.value = null;
    },
    dismissInstall() {
      installDismissed.value = true;
      localStorage.setItem(DISMISS_KEY, '1');
    },
    applyUpdate() {
      const w = registration?.waiting;
      if (!w) {
        reloading = true;
        return window.location.reload();
      }
      applying = true;
      w.postMessage({ type: 'SKIP_WAITING' });
    },
  };
}
