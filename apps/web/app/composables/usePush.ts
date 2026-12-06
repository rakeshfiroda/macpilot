import { api } from '~/utils/api';
import { localKey, readLocal, writeLocal } from '~/utils/localData';
import {
  cleanKinds,
  isIOSDevice,
  pushSupport,
  subscriptionBody,
  vapidKeyBytes,
  type PushKind,
  type PushRecord,
  type PushSupport,
} from '~/utils/push';

/**
 * Notifications on this phone (Phase 5 part 2). One push subscription per phone, registered
 * with a request signed by this phone's key for the Mac being viewed. The server words every
 * notification; nothing about them is stored on the phone.
 */
const support = ref<PushSupport>('unsupported');
const permission = ref<NotificationPermission | 'unsupported'>('unsupported');
const record = ref<PushRecord | null>(null);
const busy = ref<'' | 'enable' | 'save' | 'disable' | 'test'>('');
let started = false;

// Per phone, not per Mac: the same subscription carries every Mac's notifications.
const recordKey = (userId: string) => localKey(userId, 'phone', 'push');

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error('The app’s background worker isn’t running. Reload MacPilot and try again.'),
          ),
        8000,
      ),
    ),
  ]);
  return reg;
}

export function usePush(deviceId: string) {
  const auth = useAuth();
  const store = useControllerStore();
  const cfg = useRuntimeConfig();
  const publicKey = String(cfg.public.vapidPublicKey ?? '');

  function detect() {
    const nav = navigator as Navigator & { standalone?: boolean };
    support.value = pushSupport({
      hasPushManager: 'PushManager' in window,
      hasNotification: 'Notification' in window,
      hasServiceWorker: 'serviceWorker' in navigator,
      isIOS: isIOSDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints ?? 0),
      standalone:
        window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true,
      publicKey,
    });
    permission.value = 'Notification' in window ? Notification.permission : 'unsupported';
    const uid = auth.session.value?.userId;
    record.value = uid ? readLocal<PushRecord>(recordKey(uid)) : null;
    if (record.value)
      record.value = { ...record.value, categories: cleanKinds(record.value.categories) };
  }

  function save(r: PushRecord | null) {
    const uid = auth.session.value?.userId;
    if (!uid) return;
    record.value = r;
    if (r) writeLocal(recordKey(uid), r);
    else localStorage.removeItem(recordKey(uid));
  }

  async function register(sub: PushSubscription, categories: PushKind[]) {
    const token = await auth.accessToken();
    const id = store.identities[deviceId];
    if (!token) throw new Error('Your session has expired. Sign in again.');
    if (!id) throw new Error('This phone is not paired with this Mac.');
    await api('/api/v1/push/subscriptions', {
      accessToken: token,
      body: {
        controllerId: id.controllerId,
        keyId: id.keyId,
        subscription: subscriptionBody(sub.toJSON()),
        categories,
      },
      signWith: id.privateKey,
    });
    save({ endpoint: sub.endpoint, categories });
  }

  async function run<T>(kind: typeof busy.value, fn: () => Promise<T>): Promise<T> {
    busy.value = kind;
    try {
      return await fn();
    } finally {
      busy.value = '';
    }
  }

  /** Must start from a tap: iOS only shows the permission prompt for a user gesture. */
  async function enable(categories: PushKind[]) {
    if (support.value !== 'ok') return;
    busy.value = 'enable';
    try {
      // First thing in the tap handler, before any other await.
      const result = await Notification.requestPermission();
      permission.value = result;
      if (result !== 'granted') return;
      const reg = await registration();
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKeyBytes(publicKey),
        }));
      await register(sub, categories);
    } finally {
      busy.value = '';
    }
  }

  async function setCategories(categories: PushKind[]) {
    await run('save', async () => {
      const sub = await (await registration()).pushManager.getSubscription();
      if (!sub) {
        save(null);
        throw new Error('Notifications were turned off on this phone. Turn them on again.');
      }
      await register(sub, categories);
    });
  }

  async function disable() {
    await run('disable', async () => {
      const sub = await (await registration()).pushManager.getSubscription();
      const endpoint = sub?.endpoint ?? record.value?.endpoint;
      const token = await auth.accessToken();
      if (endpoint && token)
        await api('/api/v1/push/subscriptions', {
          method: 'DELETE',
          accessToken: token,
          body: { endpoint },
        });
      await sub?.unsubscribe().catch(() => {});
      save(null);
    });
  }

  async function test() {
    await run('test', async () => {
      const token = await auth.accessToken();
      const id = store.identities[deviceId];
      if (!token || !id) throw new Error('This phone is not paired with this Mac.');
      await api('/api/v1/push/test', {
        accessToken: token,
        body: { controllerId: id.controllerId, keyId: id.keyId, deviceId },
        signWith: id.privateKey,
      });
    });
  }

  /**
   * When opened: if notifications were on, make sure the server still has this phone's current
   * subscription (the browser can replace it). Also on the worker's MP_PUSH_CHANGED message.
   */
  async function refresh() {
    detect();
    if (support.value !== 'ok' || !record.value || permission.value !== 'granted') return;
    try {
      const reg = await registration();
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKeyBytes(publicKey),
        }));
      await register(sub, record.value.categories);
    } catch {
      /* best effort; the screen shows the state it can see */
    }
  }

  if (!started && import.meta.client) {
    started = true;
    navigator.serviceWorker?.addEventListener('message', (e) => {
      if (e.data?.type === 'MP_PUSH_CHANGED') void refresh();
    });
  }

  return {
    support: readonly(support),
    permission: readonly(permission),
    enabled: computed(() => record.value !== null && permission.value === 'granted'),
    categories: computed(() => record.value?.categories ?? []),
    busy: readonly(busy),
    detect,
    refresh,
    enable,
    setCategories,
    disable,
    test,
  };
}

/** Sign-out: remove this phone's subscription from the server and the browser (best effort). */
export async function removePushOnSignOut(accessToken: string | null) {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    if (accessToken)
      await api('/api/v1/push/subscriptions', {
        method: 'DELETE',
        accessToken,
        body: { endpoint: sub.endpoint },
      }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch {
    /* sign-out must never fail because of notifications */
  }
}
