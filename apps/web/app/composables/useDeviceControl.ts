import type { CommandPayloads, CommandType, DeviceState } from '@macpilot/protocol';
import type { InjectionKey } from 'vue';
import {
  isTerminal,
  DeviceSession,
  type CommandOutcome,
  type SessionSnapshot,
} from '~/utils/deviceSession';
import { Coalescer } from '~/utils/coalescer';
import { ApiError } from '~/utils/api';

type Capability = { supported: boolean; enabled: boolean; reason?: string };

const REASONS: Record<string, string> = {
  PERMISSION_REQUIRED: 'Needs Accessibility on the Mac',
  DISABLED_BY_USER: 'Paused on the Mac',
  UNSUPPORTED_HARDWARE: 'Not supported on this Mac',
  UNSUPPORTED_OS: 'Needs a newer macOS',
  NO_DEVICE: 'No device',
  TEMPORARILY_UNAVAILABLE: 'Unavailable right now',
  VERSION_INCOMPATIBLE: 'Update MacPilot on the Mac',
  BROWSER_REQUIRED: 'Open Chrome on the Mac',
  EXTENSION_REQUIRED: 'Turn on the MacPilot Chrome extension',
};

export function failureMessage(o: CommandOutcome): string {
  return o.error?.message ?? `Command ${o.status.replace('_', ' ')}.`;
}

/** Connects the device screens to one Mac. Realtime code is loaded only on these routes. */
export function useDeviceControl(deviceId: string) {
  const store = useControllerStore();
  const snap = shallowRef<SessionSnapshot | null>(null);
  const setupError = ref<string | null>(null);
  const tokenError = ref<string | null>(null);
  const visible = ref(typeof document === 'undefined' || document.visibilityState === 'visible');
  let session: DeviceSession | null = null;

  const onVisible = () => {
    visible.value = document.visibilityState === 'visible';
    if (visible.value) session?.resume();
  };

  onMounted(async () => {
    document.addEventListener('visibilitychange', onVisible);
    try {
      if (
        !store.loaded ||
        !store.devices.some((d) => d.id === deviceId) ||
        !store.identities[deviceId]
      )
        await store.load();
      const id = store.identities[deviceId];
      if (!id) {
        setupError.value = 'not-paired';
        return;
      }
      const { AblyTransport } = await import('~/utils/ablyTransport');
      const transport = new AblyTransport(async () => {
        try {
          const tr = await store.realtimeToken(deviceId);
          tokenError.value = null;
          return tr;
        } catch (e) {
          tokenError.value = e instanceof Error ? e.message : 'Could not connect.';
          throw e;
        }
      });
      session = new DeviceSession(
        transport,
        { deviceId, controllerId: id.controllerId, keyId: id.keyId, privateKey: id.privateKey },
        (s) => (snap.value = s),
      );
      session.start();
    } catch (e) {
      setupError.value =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Something went wrong.';
    }
  });

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible);
    outputVolume.dispose();
    inputVolume.dispose();
    session?.stop();
    session = null;
  });

  const connection = computed(() => snap.value?.connection ?? 'connecting');
  const connectionReason = computed(() => snap.value?.connectionReason);
  const deviceOnline = computed(() => snap.value?.deviceOnline ?? null);
  const state = computed<DeviceState>(() => snap.value?.synced.state ?? {});
  const revision = computed(() => snap.value?.synced.revision ?? 0);
  const updatedAt = computed(() => snap.value?.synced.updatedAt ?? null);
  const commands = computed(() => snap.value?.commands ?? []);
  const ready = computed(() => connection.value === 'connected' && deviceOnline.value === true);
  const paused = computed(() => state.value.connection?.remoteAccessPaused === true);

  /** Whether a capability can be used now, and if not, a short reason for the UI. */
  function cap(name: string): { enabled: boolean; note: string | null; reason?: string } {
    if (!ready.value) return { enabled: false, note: null };
    const c = state.value.capabilities?.[name] as Capability | undefined;
    if (!c)
      return { enabled: false, note: 'Update MacPilot on the Mac', reason: 'VERSION_INCOMPATIBLE' };
    if (c.enabled) return { enabled: true, note: null };
    return { enabled: false, note: REASONS[c.reason ?? ''] ?? 'Unavailable', reason: c.reason };
  }

  // --- Discrete actions: one pending flag and one error per key --------------
  const pending = reactive<Record<string, boolean>>({});
  const errors = reactive<Record<string, string | null>>({});

  async function act<T extends CommandType>(
    key: string,
    type: T,
    payload: CommandPayloads[T],
  ): Promise<CommandOutcome> {
    if (!session)
      return { status: 'send_failed', error: { code: 'NOT_READY', message: 'Not connected yet.' } };
    pending[key] = true;
    errors[key] = null;
    const o = await session.request(type, payload);
    pending[key] = false;
    if (o.status !== 'succeeded') errors[key] = failureMessage(o);
    return o;
  }

  /** Request without UI bookkeeping (lists, icons, leases). */
  function request<T extends CommandType>(type: T, payload: CommandPayloads[T]) {
    if (!session)
      return Promise.resolve<CommandOutcome>({
        status: 'send_failed',
        error: { code: 'NOT_READY', message: 'Not connected yet.' },
      });
    return session.request(type, payload);
  }

  // --- Continuous volume controls (output and input) -------------------------
  function volumeControl(scope: 'output' | 'input') {
    const type = scope === 'output' ? 'audio.output.setVolume' : 'audio.input.setVolume';
    const local = ref<number | null>(null);
    const pendingId = ref<string | null>(null);
    const error = ref<string | null>(null);
    const coalescer = new Coalescer<number>((v) => {
      void session?.send(type, { volume: v }).then((c) => (pendingId.value = c.commandId));
    });
    watch([commands, revision], () => {
      const id = pendingId.value;
      if (!id) return;
      const c = commands.value.find((x) => x.commandId === id);
      if (!c || !isTerminal(c.status)) return;
      const caughtUp =
        c.status === 'succeeded' &&
        (c.stateRevision === undefined || revision.value >= c.stateRevision);
      if (c.status !== 'succeeded')
        error.value = c.error?.message ?? `Command ${c.status.replace('_', ' ')}.`;
      if (caughtUp || c.status !== 'succeeded') {
        pendingId.value = null;
        local.value = null;
      }
    });
    const confirmed = computed(() => state.value.audio?.[scope]?.volume ?? null);
    return {
      value: computed(() => local.value ?? confirmed.value),
      confirmed,
      error,
      drag(v: number) {
        error.value = null;
        local.value = v;
        coalescer.update(v);
      },
      commit(v: number) {
        error.value = null;
        local.value = v;
        coalescer.commit(v);
      },
      dispose: () => coalescer.dispose(),
    };
  }
  const outputVolume = volumeControl('output');
  const inputVolume = volumeControl('input');

  // --- Monitoring lease: only while a monitor view is open and visible -------
  let monitorUsers = 0;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  const history = ref<Array<{ t: number; cpu: number; mem: number }>>([]);
  watch(
    () => state.value.monitor?.sampledAt,
    (t) => {
      const m = state.value.monitor;
      if (!t || !m?.live || m.cpuPercent == null) return;
      const mem = m.memory?.totalBytes
        ? ((m.memory.usedBytes ?? 0) / m.memory.totalBytes) * 100
        : 0;
      const next = [...history.value, { t, cpu: m.cpuPercent, mem }];
      history.value = next.slice(-60); // bounded: two minutes at 2 s
    },
  );
  const renewLease = () => {
    if (ready.value && visible.value) void request('monitor.subscribe', {});
  };
  function syncLease() {
    const want = monitorUsers > 0 && visible.value && ready.value;
    if (want && !leaseTimer) {
      renewLease();
      leaseTimer = setInterval(renewLease, 20_000);
    } else if (!want && leaseTimer) {
      clearInterval(leaseTimer);
      leaseTimer = null;
      if (ready.value) void request('monitor.unsubscribe', {});
    }
  }
  watch([visible, ready], syncLease);
  function useMonitor() {
    onMounted(() => {
      monitorUsers++;
      syncLease();
    });
    onBeforeUnmount(() => {
      monitorUsers--;
      syncLease();
    });
  }
  onBeforeUnmount(() => leaseTimer && clearInterval(leaseTimer));

  // --- Installed apps and icons (cached for this page's lifetime) ------------
  const installed = ref<Array<{ bundleId: string; name: string }> | null>(null);
  const installedError = ref<string | null>(null);
  const loadingApps = ref(false);
  const icons = reactive<Record<string, string | null>>({});
  let iconQueue: string[] = [];
  let iconWorkers = 0;

  async function loadInstalled(force = false) {
    if (loadingApps.value || (installed.value && !force)) return;
    loadingApps.value = true;
    installedError.value = null;
    const o = await request('apps.list', {});
    loadingApps.value = false;
    if (o.status === 'succeeded' && Array.isArray(o.result?.apps))
      installed.value = (o.result.apps as Array<{ bundleId: string; name: string }>)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name));
    else installedError.value = failureMessage(o);
  }

  function wantIcon(bundleId: string) {
    if (bundleId in icons || iconQueue.includes(bundleId)) return;
    iconQueue.push(bundleId);
    while (iconWorkers < 2 && iconQueue.length) void iconWorker();
  }
  async function iconWorker() {
    iconWorkers++;
    while (iconQueue.length && ready.value) {
      const id = iconQueue.shift()!;
      const o = await request('apps.icon', { bundleId: id });
      const png = o.status === 'succeeded' ? (o.result?.png as string | undefined) : undefined;
      icons[id] = png ? `data:image/png;base64,${png}` : null;
    }
    iconWorkers--;
  }
  watch(ready, (r) => {
    if (!r) iconQueue = [];
  });

  return {
    setupError,
    tokenError,
    connection,
    connectionReason,
    deviceOnline,
    ready,
    paused,
    state,
    updatedAt,
    commands,
    cap,
    act,
    request,
    pending,
    errors,
    outputVolume,
    inputVolume,
    history,
    useMonitor,
    installed,
    installedError,
    loadingApps,
    loadInstalled,
    icons,
    wantIcon,
  };
}

export type DeviceControl = ReturnType<typeof useDeviceControl>;
export const DEVICE_KEY: InjectionKey<DeviceControl> = Symbol('device');

/** The device session provided by pages/devices/[id].vue. */
export function useDevice(): DeviceControl {
  const d = inject(DEVICE_KEY);
  if (!d) throw new Error('useDevice() outside a device page');
  return d;
}
