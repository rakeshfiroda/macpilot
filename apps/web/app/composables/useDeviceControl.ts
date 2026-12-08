import {
  COMMAND_CATALOG,
  type CommandPayloads,
  type CommandType,
  type DeviceState,
} from '@macpilot/protocol';
import type { InjectionKey } from 'vue';
import {
  isTerminal,
  DeviceSession,
  type CommandOutcome,
  type SessionSnapshot,
} from '~/utils/deviceSession';
import { Coalescer } from '~/utils/coalescer';
import { HeldValue } from '~/utils/heldValue';
import { ApiError } from '~/utils/api';
import { localKey, readLocal, writeLocal } from '~/utils/localData';
import { cacheableState, type CachedState } from '~/utils/stateCache';
import { mergeHistory, typicalLatency, type HistoryEntry } from '~/utils/history';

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
  OFF_IN_MAC_SETTINGS: 'Turn on in MacPilot Settings on the Mac',
};

export function failureMessage(o: CommandOutcome): string {
  return o.error?.message ?? `Command ${o.status.replace('_', ' ')}.`;
}

/** Connects the device screens to one Mac. Realtime code is loaded only on these routes. */
export function useDeviceControl(deviceId: string, opts: { startGate?: Promise<void> } = {}) {
  const store = useControllerStore();
  const userId = useAuth().session.value?.userId ?? null;
  const key = (kind: 'state' | 'history') => (userId ? localKey(userId, deviceId, kind) : null);
  // Last known state and this phone's command log, kept on the phone between visits.
  const stateKey = key('state');
  const historyKey = key('history');
  const cached = shallowRef<CachedState | null>(stateKey ? readLocal<CachedState>(stateKey) : null);
  const history = shallowRef<readonly HistoryEntry[]>(
    (historyKey ? readLocal<HistoryEntry[]>(historyKey) : null) ?? [],
  );
  const snap = shallowRef<SessionSnapshot | null>(null);
  const setupError = ref<string | null>(null);
  const tokenError = ref<string | null>(null);
  const visible = ref(typeof document === 'undefined' || document.visibilityState === 'visible');
  let session: DeviceSession | null = null;

  const saveState = () => {
    const s = snap.value?.synced;
    if (!stateKey || !s || s.revision === 0 || !s.updatedAt) return;
    const entry = { savedAt: s.updatedAt, state: cacheableState(s.state) };
    cached.value = entry;
    writeLocal(stateKey, entry);
  };
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleSave = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveState();
    }, 3000);
  };

  const onVisible = () => {
    visible.value = document.visibilityState === 'visible';
    if (visible.value) session?.resume();
    else saveState();
  };

  onMounted(async () => {
    document.addEventListener('visibilitychange', onVisible);
    try {
      // Step-by-step mode: start the live part only after every card was shown (see diag.ts).
      if (opts.startGate) {
        await opts.startGate;
        crumb('steps: live start');
      }
      if (
        !store.loaded ||
        !store.devices.some((d) => d.id === deviceId) ||
        !store.identities[deviceId]
      ) {
        crumb('live: loading Macs');
        await store.load();
        crumb('live: Macs loaded');
      }
      const id = store.identities[deviceId];
      if (!id) {
        setupError.value = 'not-paired';
        return;
      }
      crumb('live: loading realtime');
      const { AblyTransport } = await import('~/utils/ablyTransport');
      crumb('live: realtime loaded');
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
      crumb('live: starting session');
      session.start();
      crumb('live: session started');
    } catch (e) {
      crumb(`live: setup failed ${describeError(e)}`);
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
    if (saveTimer) clearTimeout(saveTimer);
    saveState();
    outputVolume.dispose();
    inputVolume.dispose();
    session?.stop();
    session = null;
  });

  const connection = computed(() => snap.value?.connection ?? 'connecting');
  const connectionReason = computed(() => snap.value?.connectionReason);
  const deviceOnline = computed(() => snap.value?.deviceOnline ?? null);
  const revision = computed(() => snap.value?.synced.revision ?? 0);
  /** Live state once the Mac has sent any; until then the last state saved on this phone. */
  const live = computed(() => revision.value > 0);
  const state = computed<DeviceState>(() =>
    live.value ? (snap.value?.synced.state ?? {}) : (cached.value?.state ?? {}),
  );
  const updatedAt = computed(() =>
    live.value ? (snap.value?.synced.updatedAt ?? null) : (cached.value?.savedAt ?? null),
  );
  const commands = computed(() => snap.value?.commands ?? []);
  // Step log (utils/diag.ts): the live phase, so a freeze after the screen appears can be traced.
  watch(connection, (v) => crumb(`live: connection ${v}`));
  watch(deviceOnline, (v) => crumb(`live: Mac online ${v}`));
  watch(
    () => revision.value > 0,
    (on) => {
      if (!on) return;
      const st = snap.value?.synced.state ?? {};
      crumb(`live: first state, parts ${Object.keys(st).sort().join(',')}`);
    },
  );
  const seenStatus = new Map<string, string>();
  watch(commands, (list) => {
    for (const c of list) {
      if (seenStatus.get(c.commandId) === c.status) continue;
      seenStatus.set(c.commandId, c.status);
      crumb(`cmd ${c.type} ${c.status}${c.error ? ` ${c.error.code}` : ''}`);
    }
  });
  watch(revision, (r) => r > 0 && scheduleSave());
  watch(commands, (list) => {
    const next = mergeHistory(history.value, list);
    if (next === history.value) return;
    const known = new Set(history.value.map((e) => e.id));
    history.value = next;
    if (historyKey) writeLocal(historyKey, next);
    // Commands whose policy asks for an audit trail also go to the account's activity log.
    for (const e of next) {
      if (known.has(e.id) || COMMAND_CATALOG[e.type]?.audit !== 'metadata') continue;
      void store.reportActivity(deviceId, e).catch(() => {});
    }
  });
  function clearHistory() {
    history.value = [];
    if (historyKey) writeLocal(historyKey, []);
  }
  const ready = computed(() => connection.value === 'connected' && deviceOnline.value === true);
  const paused = computed(() => state.value.connection?.remoteAccessPaused === true);

  /** Whether a capability can be used now, and if not, a short reason for the UI. */
  function cap(name: string): { enabled: boolean; note: string | null; reason?: string } {
    if (!ready.value) return { enabled: false, note: null };
    const c = state.value.capabilities?.[name] as Capability | undefined;
    if (!c)
      return { enabled: false, note: 'Update MacPilot on the Mac', reason: 'VERSION_INCOMPATIBLE' };
    if (c.enabled) return { enabled: true, note: null };
    const note =
      name === 'display.appearance' && c.reason === 'PERMISSION_REQUIRED'
        ? 'Allow in Privacy & Security › Automation on the Mac'
        : (REASONS[c.reason ?? ''] ?? 'Unavailable');
    return { enabled: false, note, reason: c.reason };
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

  // --- Instant feedback for toggles ------------------------------------------
  // While a toggle's command is in flight, the control shows the value the user asked for
  // (marked pending), so a tap reacts at once. The intent is dropped when the Mac's state has
  // caught up with the command, or on any failure, so the confirmed value always wins.
  const intents = reactive<Record<string, unknown>>({});
  const intentRevision = new Map<string, number>();
  async function actIntent<T extends CommandType>(
    key: string,
    intended: unknown,
    type: T,
    payload: CommandPayloads[T],
  ): Promise<CommandOutcome> {
    intents[key] = intended;
    intentRevision.delete(key);
    const o = await act(key, type, payload);
    if (
      o.status === 'succeeded' &&
      o.stateRevision !== undefined &&
      revision.value < o.stateRevision
    )
      intentRevision.set(key, o.stateRevision);
    else if (o.status !== 'succeeded' || o.stateRevision !== undefined)
      Reflect.deleteProperty(intents, key);
    else
      // No revision reported: keep the intent briefly while the state message arrives.
      setTimeout(() => !isPending(key) && Reflect.deleteProperty(intents, key), 1500);
    return o;
  }
  const isPending = (key: string) => pending[key] === true;
  watch(revision, (r) => {
    for (const [key, want] of intentRevision)
      if (r >= want) (intentRevision.delete(key), Reflect.deleteProperty(intents, key));
  });

  /** Typical time the Mac takes to answer, measured on this phone (null until known). */
  const latency = computed(
    () =>
      typicalLatency(commands.value.flatMap((c) => (c.rttMs !== undefined ? [c.rttMs] : []))) ??
      typicalLatency(history.value.flatMap((e) => (e.ms !== undefined ? [e.ms] : []))),
  );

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
    // HeldValue keeps what the person set on screen until the Mac confirms it (no snap-back).
    const version = ref(0);
    const held = new HeldValue(() => version.value++);
    const sentIds = new Map<string, number>(); // commandId -> send sequence
    let timeout: ReturnType<typeof setTimeout> | null = null;
    function check() {
      for (const [id, seq] of sentIds) {
        const c = commands.value.find((x) => x.commandId === id);
        if (!c || !isTerminal(c.status)) continue;
        sentIds.delete(id);
        held.result(seq, {
          ok: c.status === 'succeeded',
          stateRevision: c.stateRevision,
          error: c.error?.message ?? `Command ${c.status.replace('_', ' ')}.`,
        });
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => held.tick(), 3050);
      }
    }
    const coalescer = new Coalescer<number>((v) => {
      const seq = held.sent();
      if (!session) return held.result(seq, { ok: false, error: 'Not connected yet.' });
      session.send(type, { volume: v }).then(
        (c) => (sentIds.set(c.commandId, seq), check()),
        () => held.result(seq, { ok: false, error: 'Could not send to the Mac.' }),
      );
    });
    watch(commands, check);
    const confirmed = computed(() => state.value.audio?.[scope]?.volume ?? null);
    watch([revision, confirmed], ([r, v]) => held.state(r, v), { immediate: true });
    return {
      value: computed(() => (version.value, held.local ?? confirmed.value)),
      confirmed,
      error: computed(() => (version.value, held.error)),
      drag(v: number) {
        held.update(v);
        coalescer.update(v);
      },
      commit(v: number) {
        coalescer.commit(v);
        held.commit(v);
      },
      dispose: () => {
        coalescer.dispose();
        if (timeout) clearTimeout(timeout);
      },
    };
  }
  const outputVolume = volumeControl('output');
  const inputVolume = volumeControl('input');

  // --- Monitoring lease: only while a monitor view is open and visible -------
  let monitorUsers = 0;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  const samples = ref<Array<{ t: number; cpu: number; mem: number }>>([]);
  watch(
    () => state.value.monitor?.sampledAt,
    (t) => {
      const m = state.value.monitor;
      if (!t || !m?.live || m.cpuPercent == null) return;
      const mem = m.memory?.totalBytes
        ? ((m.memory.usedBytes ?? 0) / m.memory.totalBytes) * 100
        : 0;
      const next = [...samples.value, { t, cpu: m.cpuPercent, mem }];
      samples.value = next.slice(-60); // bounded: two minutes at 2 s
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

  // Icons asked for while the Mac is offline wait and load once it connects.
  const iconLoader = createIconLoader({
    ready: () => ready.value,
    has: (id) => id in icons,
    fetch: async (id) => {
      const o = await request('apps.icon', { bundleId: id });
      const png = o.status === 'succeeded' ? (o.result?.png as string | undefined) : undefined;
      return png ? `data:image/png;base64,${png}` : null;
    },
    set: (id, url) => (icons[id] = url),
  });
  const wantIcon = (bundleId: string) => iconLoader.want(bundleId);
  watch(ready, (r) => iconLoader.readyChanged(r));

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
    live,
    history,
    clearHistory,
    cap,
    act,
    actIntent,
    intents,
    latency,
    /** Ask the Mac for a fresh snapshot now (the "Try again" button). */
    resume: () => session?.resume(),
    request,
    pending,
    errors,
    outputVolume,
    inputVolume,
    samples,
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
/** Step-by-step mode of the Mac screen (see utils/diag.ts): `done` starts the live part. */
export const STEPS_KEY: InjectionKey<{ on: boolean; done: () => void }> = Symbol('steps');

/** The device session provided by pages/devices/[id].vue. */
export function useDevice(): DeviceControl {
  const d = inject(DEVICE_KEY);
  if (!d) throw new Error('useDevice() outside a device page');
  return d;
}
