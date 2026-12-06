import type { InjectionKey } from 'vue';
import type { AutomationListResult } from '@macpilot/protocol';
import type { DeviceControl } from './useDeviceControl';
import { failureMessage } from './useDeviceControl';
import { localKey, readLocal, writeLocal } from '~/utils/localData';
import { cleanScene, cleanSchedule, type Scene, type Schedule } from '~/utils/automation';

/**
 * Scenes, schedules and recent runs as stored on the Mac. Loaded with automation.list whenever
 * the Mac reports a new automation revision; the last list is kept on this phone so the Control
 * tab can show scenes while the Mac is offline (they cannot run until it is back).
 */
export function createAutomation(c: DeviceControl, deviceId: string) {
  const userId = useAuth().session.value?.userId ?? null;
  const key = userId ? localKey(userId, deviceId, 'automation') : null;
  const data = shallowRef<AutomationListResult | null>(key ? cachedList(key) : null);
  const loading = ref(false);
  const loadError = ref<string | null>(null);
  const cap = computed(() => c.cap('automation.scenes'));
  const macRevision = computed(() => c.state.value.automation?.revision);

  async function load() {
    if (!c.ready.value || loading.value || !cap.value.enabled) return;
    loading.value = true;
    const o = await c.request('automation.list', {});
    loading.value = false;
    if (o.status === 'succeeded' && o.result) {
      data.value = o.result as unknown as AutomationListResult;
      loadError.value = null;
      if (key) writeLocal(key, data.value);
    } else loadError.value = failureMessage(o);
  }
  watch(
    [c.ready, macRevision, () => cap.value.enabled],
    ([ready, rev, enabled]) => {
      if (ready && enabled && (!data.value || rev === undefined || data.value.revision !== rev))
        void load();
    },
    { immediate: true },
  );

  const scenes = computed(() => data.value?.scenes ?? []);
  const schedules = computed(() => data.value?.schedules ?? []);
  const runs = computed(() => data.value?.runs ?? []);
  const revision = () => data.value?.revision ?? macRevision.value ?? 0;
  const running = computed(() => c.state.value.automation?.running ?? null);
  const lastRun = computed(() => c.state.value.automation?.lastRun ?? null);
  const awaitingApproval = computed(() => c.state.value.automation?.awaitingApproval ?? 0);

  async function after(o: Awaited<ReturnType<DeviceControl['act']>>) {
    // Someone else changed the list: reload so the next save starts from the current version.
    if (o.status === 'succeeded' || o.error?.code === 'CONFLICT') await load();
    return o;
  }
  const saveScene = async (scene: Scene) =>
    after(
      await c.act('automation.save', 'automation.saveScene', {
        scene: cleanScene(scene) as never,
        baseRevision: revision(),
      }),
    );
  const deleteScene = async (id: string) =>
    after(
      await c.act('automation.delete', 'automation.deleteScene', { id, baseRevision: revision() }),
    );
  const saveSchedule = async (s: Schedule) =>
    after(
      await c.act('automation.save', 'automation.saveSchedule', {
        schedule: cleanSchedule(s),
        baseRevision: revision(),
      }),
    );
  const deleteSchedule = async (id: string) =>
    after(
      await c.act('automation.delete', 'automation.deleteSchedule', {
        id,
        baseRevision: revision(),
      }),
    );
  const run = (sceneId: string, confirmed = false) =>
    c.act(
      `scene:${sceneId}`,
      'automation.execute',
      confirmed ? { sceneId, confirmed } : { sceneId },
    );
  const cancel = (runId: string) => c.act('scene.cancel', 'automation.cancel', { runId });

  // The run log in the list is refreshed when a run ends.
  watch(
    () => lastRun.value?.runId,
    (id, old) => id && id !== old && c.ready.value && void load(),
  );

  /** App names from the Mac's lists, for step and trigger descriptions. */
  function appName(bundleId: string): string | undefined {
    return (
      c.installed.value?.find((a) => a.bundleId === bundleId)?.name ??
      c.state.value.apps?.running?.find((a) => a.bundleId === bundleId)?.name
    );
  }

  return {
    cap,
    loading,
    loadError,
    loaded: computed(() => data.value !== null),
    scenes,
    schedules,
    runs,
    running,
    lastRun,
    awaitingApproval,
    load,
    saveScene,
    deleteScene,
    saveSchedule,
    deleteSchedule,
    run,
    cancel,
    appName,
    sceneById: (id: string) => scenes.value.find((s) => s.id === id),
  };
}

/** The list saved on this phone, or null if missing or not in the expected shape. */
function cachedList(key: string): AutomationListResult | null {
  const v = readLocal<AutomationListResult>(key);
  const ok =
    !!v &&
    typeof v === 'object' &&
    Number.isInteger(v.revision) &&
    Array.isArray(v.scenes) &&
    Array.isArray(v.schedules) &&
    Array.isArray(v.runs) &&
    v.scenes.every((s) => s && typeof s.name === 'string' && Array.isArray(s.steps));
  return ok ? v : null;
}

export type Automation = ReturnType<typeof createAutomation>;

/**
 * Used when scenes could not be set up on this phone, so the rest of the Mac screen still opens.
 * Everything is empty and the capability is off with a note.
 */
export function unavailableAutomation(c: DeviceControl, reason: string): Automation {
  const off = computed(() => ({
    enabled: false,
    note: "Scenes couldn't load on this phone",
    reason: 'UNAVAILABLE_ON_PHONE',
  }));
  const failed = async () =>
    ({
      status: 'send_failed',
      error: { code: 'UNAVAILABLE', message: `Scenes couldn't load on this phone: ${reason}` },
    }) as Awaited<ReturnType<DeviceControl['act']>>;
  const none = computed(() => null);
  return {
    cap: off,
    loading: ref(false),
    loadError: ref(`Scenes couldn't load on this phone: ${reason}`),
    loaded: computed(() => false),
    scenes: computed(() => []),
    schedules: computed(() => []),
    runs: computed(() => []),
    running: none,
    lastRun: none,
    awaitingApproval: computed(() => 0),
    load: async () => {},
    saveScene: failed,
    deleteScene: failed,
    saveSchedule: failed,
    deleteSchedule: failed,
    run: failed,
    cancel: failed,
    appName: () => undefined,
    sceneById: () => undefined,
  } as unknown as Automation;
}
export const AUTOMATION_KEY: InjectionKey<Automation> = Symbol('automation');

export function useAutomation(): Automation {
  const a = inject(AUTOMATION_KEY);
  if (!a) throw new Error('useAutomation() used outside a device page');
  return a;
}
