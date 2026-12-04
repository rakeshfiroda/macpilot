import { isTerminal, DeviceSession, type SessionSnapshot } from '~/utils/deviceSession';
import { Coalescer } from '~/utils/coalescer';
import { ApiError } from '~/utils/api';

/** Connects one screen to one Mac. Realtime code is loaded only on this route. */
export function useDeviceControl(deviceId: string) {
  const store = useControllerStore();
  const snap = shallowRef<SessionSnapshot | null>(null);
  const setupError = ref<string | null>(null);
  const tokenError = ref<string | null>(null);
  let session: DeviceSession | null = null;

  const onVisible = () => {
    if (document.visibilityState === 'visible') session?.resume();
  };

  onMounted(async () => {
    try {
      // Reload when this Mac or its identity is not known yet (e.g. just linked/paired).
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
      document.addEventListener('visibilitychange', onVisible);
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
    volumeCoalescer.dispose();
    session?.stop();
    session = null;
  });

  const connection = computed(() => snap.value?.connection ?? 'connecting');
  const connectionReason = computed(() => snap.value?.connectionReason);
  const deviceOnline = computed(() => snap.value?.deviceOnline ?? null);
  const state = computed(() => snap.value?.synced.state ?? {});
  const updatedAt = computed(() => snap.value?.synced.updatedAt ?? null);
  const commands = computed(() => snap.value?.commands ?? []);
  const ready = computed(() => connection.value === 'connected' && deviceOnline.value === true);

  // --- Volume: local value while dragging and until the Mac confirms ---------
  const localVolume = ref<number | null>(null);
  const pendingVolumeCommand = ref<string | null>(null);
  const volumeCoalescer = new Coalescer<number>((v) => {
    void session
      ?.send('audio.output.setVolume', { volume: v })
      .then((c) => (pendingVolumeCommand.value = c.commandId));
  });

  watch([commands, () => snap.value?.synced.revision], () => {
    const id = pendingVolumeCommand.value;
    if (!id) return;
    const c = commands.value.find((x) => x.commandId === id);
    if (!c || !isTerminal(c.status)) return;
    // Drop the local value once the authoritative state has caught up, or on failure.
    const caughtUp =
      c.status === 'succeeded' &&
      (c.stateRevision === undefined || (snap.value?.synced.revision ?? 0) >= c.stateRevision);
    if (caughtUp || c.status !== 'succeeded') {
      pendingVolumeCommand.value = null;
      localVolume.value = null;
    }
  });

  const authoritativeVolume = computed(() => state.value.audio?.output?.volume ?? null);
  const volume = computed(() => localVolume.value ?? authoritativeVolume.value);
  const muted = computed(() => state.value.audio?.output?.muted ?? null);

  function dragVolume(v: number) {
    localVolume.value = v;
    volumeCoalescer.update(v);
  }
  function commitVolume(v: number) {
    localVolume.value = v;
    volumeCoalescer.commit(v);
  }
  async function toggleMute() {
    if (muted.value === null) return;
    await session?.send(muted.value ? 'audio.output.unmute' : 'audio.output.mute', {});
  }

  const lastVolumeError = computed(() => {
    const c = commands.value.find(
      (x) =>
        x.type === 'audio.output.setVolume' ||
        x.type === 'audio.output.mute' ||
        x.type === 'audio.output.unmute',
    );
    return c && isTerminal(c.status) && c.status !== 'succeeded'
      ? (c.error?.message ?? `Command ${c.status.replace('_', ' ')}.`)
      : null;
  });

  return {
    setupError,
    tokenError,
    connection,
    connectionReason,
    deviceOnline,
    ready,
    state,
    updatedAt,
    commands,
    volume,
    muted,
    dragVolume,
    commitVolume,
    toggleMute,
    lastVolumeError,
  };
}
