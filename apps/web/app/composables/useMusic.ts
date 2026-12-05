import type { InjectionKey } from 'vue';
import type { DeviceControl } from './useDeviceControl';
import { failureMessage } from './useDeviceControl';
import { REPEAT_NEXT, addRecent, livePosition, mediaSetup, type Track } from '~/utils/media';
import { localKey, readLocal, writeLocal } from '~/utils/localData';

/**
 * Music state shared by the Music tab, the Now Playing sheet, the Up Next sheet, the mini
 * player and the Control card, so they all show the same thing. Created once per device page.
 */
export function createMusic(c: DeviceControl, deviceId: string) {
  const session = computed(() => c.state.value.media?.session);
  const setup = computed(() => mediaSetup(c.state.value));
  const isReady = computed(() => setup.value.kind === 'ready');
  const hasTrack = computed(() => isReady.value && !!session.value?.title);
  const control = computed(() => c.cap('media.control'));
  const canControl = computed(() => c.ready.value && control.value.enabled && hasTrack.value);

  // ---- Play/pause: the requested state shows at once (actIntent) --------------
  const togglePending = computed(() => c.pending['media.toggle'] === true);
  const playing = computed(
    () =>
      c.ready.value &&
      ((c.intents['media.toggle'] as boolean | undefined) ?? session.value?.playing === true),
  );
  function toggle() {
    if (togglePending.value || !canControl.value) return;
    const want = !playing.value;
    void c.actIntent('media.toggle', want, want ? 'media.play' : 'media.pause', {});
  }
  const next = () => void c.act('media.next', 'media.next', {});
  const previous = () => void c.act('media.previous', 'media.previous', {});

  // ---- Position: advanced locally between the Mac's reports --------------------
  const now = ref(Date.now());
  let tick: ReturnType<typeof setInterval> | null = null;
  watch(
    playing,
    (p) => {
      if (p && !tick) tick = setInterval(() => (now.value = Date.now()), 250);
      else if (!p && tick) {
        clearInterval(tick);
        tick = null;
        now.value = Date.now();
      }
    },
    { immediate: true },
  );
  const seekTarget = ref<{ value: number; since: number | null } | null>(null);
  const position = computed(
    () => seekTarget.value?.value ?? livePosition(session.value, now.value),
  );
  const duration = computed(() => session.value?.durationSeconds ?? null);
  const progress = computed(() =>
    position.value != null && duration.value ? Math.min(1, position.value / duration.value) : 0,
  );
  watch(
    () => session.value?.positionAt,
    (at) => {
      const t = seekTarget.value;
      if (t && t.since != null && at != null && at > t.since) seekTarget.value = null;
    },
  );
  async function seek(seconds: number) {
    seekTarget.value = { value: seconds, since: null };
    const o = await c.act('media.seek', 'media.seek', { positionSeconds: seconds });
    seekTarget.value =
      o.status === 'succeeded' ? { value: seconds, since: Date.now() - 1000 } : null;
  }

  // ---- Repeat -------------------------------------------------------------------
  const repeat = computed(() => session.value?.repeat ?? null);
  const canRepeat = computed(
    () => canControl.value && session.value?.supports?.repeat === true && repeat.value !== null,
  );
  function cycleRepeat() {
    if (!repeat.value) return;
    void c.act('media.repeat', 'media.setRepeat', { mode: REPEAT_NEXT[repeat.value] });
  }
  const repeatLabel = computed(
    () =>
      ({ off: 'Repeat is off', all: 'Repeating all', one: 'Repeating this song' })[
        repeat.value ?? 'off'
      ],
  );

  // ---- Playing a specific track ---------------------------------------------------
  const starting = ref<Track | null>(null);
  async function playTrack(t: Track) {
    if (starting.value) return;
    starting.value = t;
    const o = await c.act('media.playTrack', 'media.playTrack', { trackId: t.id });
    starting.value = null;
    if (o.status === 'succeeded' && !t.id.startsWith('queue_')) scheduleQueue(1500);
  }
  const isCurrent = (t: Track) =>
    t.current ??
    (!!session.value?.title && session.value.title.toLowerCase() === t.title.toLowerCase());

  // ---- Queue ----------------------------------------------------------------------
  const queueCap = computed(() => c.cap('media.queue'));
  const queue = ref<Track[] | null>(null);
  const queueError = ref<string | null>(null);
  let queueTimer: ReturnType<typeof setTimeout> | null = null;
  async function loadQueue() {
    if (!queueCap.value.enabled || !isReady.value) return;
    const o = await c.request('media.getQueue', {});
    if (o.status === 'succeeded') {
      queue.value = (o.result?.items as Track[] | undefined) ?? [];
      queueError.value = null;
    } else queueError.value = failureMessage(o);
  }
  function scheduleQueue(ms = 800) {
    if (queueTimer) clearTimeout(queueTimer);
    queueTimer = setTimeout(() => void loadQueue(), ms);
  }
  watch(
    () => [isReady.value && queueCap.value.enabled, session.value?.title] as const,
    ([ok]) => ok && scheduleQueue(),
    { immediate: true },
  );
  const upNext = computed(() => {
    const q = queue.value ?? [];
    const cur = q.findIndex((t) => t.current);
    return cur >= 0 ? q.slice(cur + 1) : q;
  });

  // ---- Recent searches (this phone only) ------------------------------------------
  const userId = useAuth().session.value?.userId ?? null;
  const recentKey = userId ? localKey(userId, deviceId, 'searches') : null;
  const recent = ref<string[]>((recentKey ? readLocal<string[]>(recentKey) : null) ?? []);
  function remember(q: string) {
    recent.value = addRecent(recent.value, q);
    if (recentKey) writeLocal(recentKey, recent.value);
  }

  // ---- Sheets -----------------------------------------------------------------------
  const playerOpen = ref(false);
  const queueOpen = ref(false);
  async function openOnMac() {
    await c.act('media.open', 'media.openPlayer', {});
  }

  function dispose() {
    if (tick) clearInterval(tick);
    if (queueTimer) clearTimeout(queueTimer);
  }

  return {
    session,
    setup,
    isReady,
    hasTrack,
    control,
    canControl,
    playing,
    togglePending,
    toggle,
    next,
    previous,
    position,
    duration,
    progress,
    seek,
    repeat,
    canRepeat,
    cycleRepeat,
    repeatLabel,
    starting,
    playTrack,
    isCurrent,
    queue,
    queueError,
    loadQueue,
    upNext,
    recent,
    remember,
    playerOpen,
    queueOpen,
    openOnMac,
    dispose,
  };
}

export type Music = ReturnType<typeof createMusic>;
export const MUSIC_KEY: InjectionKey<Music> = Symbol('music');

export function useMusic(): Music {
  const m = inject(MUSIC_KEY);
  if (!m) throw new Error('useMusic() outside a device page');
  return m;
}
