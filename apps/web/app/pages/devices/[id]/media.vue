<script setup lang="ts">
import { REPEAT_NEXT, livePosition, mediaSetup, type Track } from '~/utils/media';

const c = useDevice();
const session = computed(() => c.state.value.media?.session);
const setup = computed(() => mediaSetup(c.state.value));
const isReady = computed(() => setup.value.kind === 'ready');
const control = computed(() => c.cap('media.control'));
const searchCap = computed(() => c.cap('media.search'));
const queueCap = computed(() => c.cap('media.queue'));
const openCap = computed(() => c.cap('media.open'));
const hasTrack = computed(() => isReady.value && !!session.value?.title);
const canControl = computed(() => control.value.enabled && hasTrack.value);

// ---- Progress: advanced locally between the Mac's reports ------------------
const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
watch(
  () => session.value?.playing === true,
  (playing) => {
    if (playing && !tick) tick = setInterval(() => (now.value = Date.now()), 250);
    else if (!playing && tick) {
      clearInterval(tick);
      tick = null;
      now.value = Date.now();
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => tick && clearInterval(tick));

const seekTarget = ref<{ value: number; since: number | null } | null>(null);
const position = computed(() => seekTarget.value?.value ?? livePosition(session.value, now.value));
// Drop the local seek value once the Mac reports a position read after it.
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
  if (o.status === 'succeeded') seekTarget.value = { value: seconds, since: Date.now() - 1000 };
  else seekTarget.value = null;
}

// ---- Transport -------------------------------------------------------------
// Shows the requested state at once while the Mac confirms (see actIntent).
const playing = computed(
  () => (c.intents['media.toggle'] as boolean | undefined) ?? session.value?.playing === true,
);
function toggle() {
  if (togglePending.value) return;
  const want = !playing.value;
  void c.actIntent('media.toggle', want, want ? 'media.play' : 'media.pause', {});
}
const togglePending = computed(() => c.pending['media.toggle'] === true);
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
async function openPlayer() {
  await c.act('media.open', 'media.openPlayer', {});
}

// ---- Search ----------------------------------------------------------------
const query = ref('');
const results = ref<Track[] | null>(null);
const searchedFor = ref('');
const searching = computed(() => c.pending['media.search'] === true);
const showSkeleton = ref(false);
let skeletonTimer: ReturnType<typeof setTimeout> | null = null;
watch(searching, (s) => {
  if (skeletonTimer) clearTimeout(skeletonTimer);
  // Only for slow searches, so a fast answer does not flash a placeholder.
  if (s) skeletonTimer = setTimeout(() => (showSkeleton.value = true), 400);
  else showSkeleton.value = false;
});
const searchInput = ref<HTMLInputElement | null>(null);
async function search() {
  const q = query.value.trim();
  if (!q || searching.value) return;
  searchInput.value?.blur();
  const o = await c.act('media.search', 'media.search', { query: q.slice(0, 200) });
  if (o.status === 'succeeded') {
    results.value = (o.result?.results as Track[] | undefined) ?? [];
    searchedFor.value = q;
  }
}
function clearSearch() {
  query.value = '';
  results.value = null;
  c.errors['media.search'] = null;
}

const playingId = ref<string | null>(null);
async function playTrack(t: Track) {
  playingId.value = t.id;
  const o = await c.act('media.playTrack', 'media.playTrack', { trackId: t.id });
  playingId.value = null;
  if (o.status === 'succeeded' && !t.id.startsWith('queue_')) scheduleQueue(1500);
}
const isCurrent = (t: Track) =>
  t.current ??
  (!!session.value?.title && session.value.title.toLowerCase() === t.title.toLowerCase());

// ---- Queue -----------------------------------------------------------------
const queue = ref<Track[] | null>(null);
const queueError = ref<string | null>(null);
const showAllQueue = ref(false);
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
onBeforeUnmount(() => {
  if (queueTimer) clearTimeout(queueTimer);
  if (skeletonTimer) clearTimeout(skeletonTimer);
});
const upNext = computed(() => {
  const q = queue.value ?? [];
  const cur = q.findIndex((t) => t.current);
  const rest = cur >= 0 ? q.slice(cur + 1) : q;
  return showAllQueue.value ? rest : rest.slice(0, 8);
});
const moreInQueue = computed(() => {
  const q = queue.value ?? [];
  const cur = q.findIndex((t) => t.current);
  return Math.max(0, (cur >= 0 ? q.length - cur - 1 : q.length) - 8);
});

// ---- Messages --------------------------------------------------------------
const error = computed(
  () =>
    [
      'media.toggle',
      'media.next',
      'media.previous',
      'media.seek',
      'media.repeat',
      'media.playTrack',
      'media.open',
    ]
      .map((k) => c.errors[k])
      .find(Boolean) ?? null,
);
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="!c.ready.value" class="text-[14px] text-text-3">
      Media controls appear when your Mac is connected.
    </p>

    <!-- Setup: say exactly what is missing and offer the one next step. -->
    <UiCard v-else-if="!isReady" class="flex flex-col gap-3">
      <div class="flex items-center gap-3">
        <span class="flex size-11 items-center justify-center rounded-xl bg-surface-2 text-text-2">
          <MpIcon name="music" size="size-6" />
        </span>
        <h2 class="text-[17px] font-semibold">
          <template v-if="setup.kind === 'update'">Update MacPilot on the Mac</template>
          <template v-else-if="setup.kind === 'chrome'">Chrome is not open</template>
          <template v-else-if="setup.kind === 'extension'">Turn on the Chrome extension</template>
          <template v-else-if="setup.kind === 'player'">Open YouTube Music</template>
          <template v-else-if="setup.kind === 'signed_out'">Sign in to YouTube Music</template>
          <template v-else>YouTube Music not recognised</template>
        </h2>
      </div>
      <p class="text-[15px] leading-snug text-text-2">
        <template v-if="setup.kind === 'update'">
          This Mac's MacPilot version does not support media control yet.
        </template>
        <template v-else-if="setup.kind === 'chrome'">
          {{
            setup.installed
              ? 'MacPilot plays music through YouTube Music in Google Chrome on your Mac.'
              : 'MacPilot plays music through YouTube Music in Google Chrome. Install Chrome on your Mac first.'
          }}
        </template>
        <template v-else-if="setup.kind === 'extension'">
          On the Mac, open MacPilot › Settings › Chrome, turn on Chrome integration and add the
          MacPilot extension to Chrome. The steps are shown there.
        </template>
        <template v-else-if="setup.kind === 'player'">
          Music plays on your Mac, not on this phone. Open YouTube Music in Chrome on the Mac to
          start.
        </template>
        <template v-else-if="setup.kind === 'signed_out'">
          Sign in to YouTube Music in Chrome on your Mac.
        </template>
        <template v-else-if="setup.kind === 'incompatible'">{{ setup.message }}</template>
      </p>
      <UiButton
        v-if="setup.kind === 'player' || (setup.kind === 'chrome' && setup.installed)"
        :disabled="!openCap.enabled || c.pending['media.open']"
        @click="openPlayer"
      >
        {{ c.pending['media.open'] ? 'Opening…' : 'Open YouTube Music on the Mac' }}
      </UiButton>
      <UiNotice v-if="c.errors['media.open']" tone="danger">{{ c.errors['media.open'] }}</UiNotice>
    </UiCard>

    <template v-if="c.ready.value && isReady">
      <!-- Now playing -->
      <section
        class="flex flex-col items-center gap-5 rounded-tile bg-surface px-5 pb-5 pt-6"
        aria-label="Now playing"
      >
        <div
          class="w-full max-w-[17rem] transition-transform duration-500 [transition-timing-function:var(--ease-drawer)]"
          :class="playing || !hasTrack ? 'scale-100' : 'scale-[0.88]'"
        >
          <MpArtwork
            :src="session?.artworkUrl"
            size="aspect-square w-full"
            rounded="rounded-2xl shadow-lg shadow-black/30"
          />
        </div>
        <div class="w-full min-w-0 text-center">
          <h2 class="truncate text-[20px] font-semibold tracking-[-0.02em]">
            {{ session?.title ?? 'Nothing playing' }}
          </h2>
          <p class="truncate text-[15px] text-text-2">
            {{
              hasTrack
                ? [session?.artist, session?.album].filter(Boolean).join(' · ')
                : 'Search for a song below.'
            }}
          </p>
        </div>
        <MpSeekBar
          class="w-full"
          :position="hasTrack ? position : null"
          :duration="hasTrack ? (session?.durationSeconds ?? null) : null"
          :disabled="!canControl || session?.supports?.seek !== true"
          :pending="c.pending['media.seek']"
          @seek="seek"
        />
        <div class="flex w-full items-center justify-between">
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full disabled:opacity-30"
            :class="repeat && repeat !== 'off' ? 'text-accent' : 'text-text-2'"
            :disabled="!canRepeat || c.pending['media.repeat']"
            :aria-label="`${repeatLabel}. Change repeat`"
            @click="cycleRepeat"
          >
            <MpIcon :name="repeat === 'one' ? 'repeat-one' : 'repeat'" size="size-5" />
          </button>
          <button
            class="mp-press flex size-14 items-center justify-center rounded-full disabled:opacity-30"
            :disabled="!canControl || c.pending['media.previous']"
            aria-label="Previous"
            @click="c.act('media.previous', 'media.previous', {})"
          >
            <MpIcon name="previous" size="size-8" />
          </button>
          <button
            class="mp-press relative flex size-16 items-center justify-center rounded-full bg-text text-bg disabled:opacity-30"
            :disabled="!canControl"
            :aria-label="playing ? 'Pause' : 'Play'"
            :aria-busy="togglePending || undefined"
            @click="toggle"
          >
            <span v-if="togglePending" class="mp-ring -inset-1.5" aria-hidden="true" />
            <MpIcon
              :name="playing ? 'pause-solid' : 'play'"
              size="size-7"
              :class="playing ? '' : 'translate-x-[1px]'"
            />
          </button>
          <button
            class="mp-press flex size-14 items-center justify-center rounded-full disabled:opacity-30"
            :disabled="!canControl || c.pending['media.next']"
            aria-label="Next"
            @click="c.act('media.next', 'media.next', {})"
          >
            <MpIcon name="next" size="size-8" />
          </button>
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full text-text-2 disabled:opacity-30"
            :disabled="!openCap.enabled || c.pending['media.open']"
            aria-label="Show YouTube Music on the Mac"
            @click="openPlayer"
          >
            <MpIcon name="external" size="size-5" />
          </button>
        </div>
        <MpSlider
          class="w-full"
          label="Mac volume"
          :value="c.outputVolume.value.value"
          :disabled="!c.cap('audio.output.volume').enabled"
          :dimmed="c.state.value.audio?.output?.muted === true"
          @input="c.outputVolume.drag"
          @commit="c.outputVolume.commit"
        >
          <template #icon><MpIcon name="speaker" size="size-5" /></template>
        </MpSlider>
        <p v-if="!control.enabled && control.note" class="text-[13px] text-text-3">
          {{ control.note }}
        </p>
        <p v-else-if="isReady && session?.message" class="text-[13px] text-text-3">
          {{ session.message }}
        </p>
      </section>

      <Transition name="mp-fade">
        <UiNotice v-if="error" tone="danger">{{ error }}</UiNotice>
      </Transition>

      <!-- Search -->
      <section aria-label="Search YouTube Music">
        <form class="flex items-center gap-2" role="search" @submit.prevent="search">
          <label class="relative block flex-1">
            <span class="sr-only">Search songs</span>
            <MpIcon
              name="search"
              size="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-text-3"
            />
            <input
              ref="searchInput"
              v-model="query"
              type="search"
              enterkeyhint="search"
              maxlength="200"
              placeholder="Songs, artists, albums"
              autocomplete="off"
              :disabled="!searchCap.enabled"
              class="min-h-11 w-full rounded-xl bg-surface pl-10 pr-3 text-[16px] outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            />
          </label>
          <button
            v-if="results !== null || query"
            type="button"
            class="min-h-11 px-1 text-[16px] text-accent"
            @click="clearSearch"
          >
            Cancel
          </button>
        </form>
        <p v-if="!searchCap.enabled && searchCap.note" class="mt-2 px-1 text-[13px] text-text-3">
          {{ searchCap.note }}
        </p>

        <div class="mt-3">
          <UiNotice v-if="c.errors['media.search']" tone="danger">{{
            c.errors['media.search']
          }}</UiNotice>
          <div
            v-else-if="showSkeleton"
            class="flex flex-col gap-2"
            aria-busy="true"
            aria-label="Searching on the Mac"
          >
            <div v-for="i in 5" :key="i" class="flex items-center gap-3 px-3 py-2">
              <div class="size-12 animate-pulse rounded-lg bg-surface-2" />
              <div class="flex-1 space-y-2">
                <div class="h-3.5 w-2/3 animate-pulse rounded bg-surface-2" />
                <div class="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
              </div>
            </div>
          </div>
          <template v-else-if="results !== null">
            <p v-if="!results.length" class="px-1 text-[14px] text-text-3">
              No songs found for “{{ searchedFor }}”.
            </p>
            <ul
              v-else
              class="overflow-hidden rounded-tile bg-surface"
              :class="searching ? 'opacity-60' : ''"
            >
              <li v-for="t in results" :key="t.id" class="border-b border-border/60 last:border-0">
                <MpTrackRow
                  :track="t"
                  :pending="playingId === t.id"
                  :playing="isCurrent(t) && playing"
                  :disabled="!control.enabled || (playingId !== null && playingId !== t.id)"
                  @play="playTrack(t)"
                />
              </li>
            </ul>
          </template>
        </div>
      </section>

      <!-- Up next -->
      <section v-if="results === null && queue && upNext.length" aria-label="Up next">
        <div class="mb-2 flex items-center justify-between px-1">
          <h2 class="text-[13px] font-semibold uppercase tracking-wide text-text-3">Up next</h2>
          <button class="text-[14px] text-accent" @click="loadQueue">Refresh</button>
        </div>
        <TransitionGroup tag="ul" name="mp-fade" class="overflow-hidden rounded-tile bg-surface">
          <li
            v-for="t in upNext"
            :key="`${t.id}:${t.title}`"
            class="border-b border-border/60 last:border-0"
          >
            <MpTrackRow
              :track="t"
              :pending="playingId === t.id"
              :disabled="!control.enabled || playingId !== null"
              @play="playTrack(t)"
            />
          </li>
        </TransitionGroup>
        <button
          v-if="!showAllQueue && moreInQueue"
          class="mt-2 w-full py-2 text-[14px] text-accent"
          @click="showAllQueue = true"
        >
          Show {{ moreInQueue }} more
        </button>
      </section>
      <p v-else-if="results === null && queueError" class="px-1 text-[13px] text-text-3">
        {{ queueError }}
      </p>

      <p class="px-1 text-[13px] leading-snug text-text-3">
        Music plays on your Mac through YouTube Music in Chrome. Nothing is streamed to this phone.
      </p>
    </template>
  </div>
</template>
