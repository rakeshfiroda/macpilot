import type { InjectionKey } from 'vue';
import type { DeviceControl } from './useDeviceControl';
import { failureMessage } from './useDeviceControl';
import type { CommandOutcome } from '~/utils/deviceSession';
import {
  REPEAT_NEXT,
  addRecent,
  livePosition,
  mediaSetup,
  sleepTimerText,
  type CollectionKind,
  type Track,
} from '~/utils/media';
import { localKey, readLocal, writeLocal } from '~/utils/localData';

/**
 * A clearer message when the Mac app or the Chrome extension is older than the command
 * (the new music commands need both updated), else the Mac's own message.
 */
export function musicFailure(o: CommandOutcome): string {
  if (o.error?.code === 'UNKNOWN_COMMAND')
    return 'Update MacPilot on the Mac (MacPilot menu › Update and Restart) to use this.';
  if (o.error?.code === 'INVALID_REQUEST')
    return 'Reload the MacPilot extension: on the Mac open MacPilot › Settings › Chrome › Show Extension Folder, then reload it in chrome://extensions.';
  return failureMessage(o);
}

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

  // ---- Albums, artists, playlists ---------------------------------------------------
  /** Per result id: opening (waiting for the Mac), or navigating (the Mac opened its page). */
  const opening = reactive<Record<string, 'opening' | 'navigating'>>({});
  async function playCollection(t: Track & { kind: CollectionKind }) {
    if (Object.values(opening).includes('opening')) return;
    opening[t.id] = 'opening';
    const o = await c.act('media.playCollection', 'media.playCollection', {
      kind: t.kind,
      id: t.id,
    });
    if (o.status === 'succeeded' && o.result?.status === 'navigating') {
      // The page is loading on the Mac; playback starts when the user taps again there.
      opening[t.id] = 'navigating';
      setTimeout(() => delete opening[t.id], 6000);
    } else {
      delete opening[t.id];
      if (o.status === 'succeeded') scheduleQueue(1500);
      else c.errors['media.playCollection'] = musicFailure(o);
    }
  }

  // ---- Play next / Add to queue -------------------------------------------------------
  async function queueAdd(
    t: Track,
    position: 'next' | 'end',
  ): Promise<{ ok: boolean; text: string }> {
    const o = await c.act('media.queueAdd', 'media.queueAdd', { trackId: t.id, position });
    if (o.status !== 'succeeded') return { ok: false, text: musicFailure(o) };
    scheduleQueue(300);
    const where = position === 'next' ? 'Plays next' : 'Added to Up Next';
    return o.result?.confirmed === true
      ? { ok: true, text: where }
      : { ok: true, text: 'Sent to YouTube Music' };
  }

  // ---- Sleep timer (kept on the Mac) ------------------------------------------------
  const sleepTimer = computed(() => c.state.value.media?.sleepTimer ?? null);
  const sleepOpen = ref(false);
  const sleepNow = ref(Date.now());
  let sleepTick: ReturnType<typeof setInterval> | null = null;
  watch(
    () => sleepTimer.value?.endsAt ?? null,
    (endsAt) => {
      if (endsAt != null && !sleepTick)
        sleepTick = setInterval(() => (sleepNow.value = Date.now()), 1000);
      else if (endsAt == null && sleepTick) {
        clearInterval(sleepTick);
        sleepTick = null;
      }
      sleepNow.value = Date.now();
    },
    { immediate: true },
  );
  const sleepText = computed(() => sleepTimerText(sleepTimer.value, sleepNow.value));
  function setSleepTimer(choice: number | 'endOfTrack' | 'cancel') {
    const payload =
      typeof choice === 'number'
        ? ({ action: 'minutes', minutes: choice } as const)
        : ({ action: choice } as const);
    return c.act('media.sleepTimer', 'media.sleepTimer', payload);
  }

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
    if (sleepTick) clearInterval(sleepTick);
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
    opening,
    playCollection,
    queueAdd,
    sleepTimer,
    sleepText,
    sleepOpen,
    setSleepTimer,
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
