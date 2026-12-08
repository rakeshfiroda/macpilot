<script setup lang="ts">
import {
  SEARCH_KINDS,
  groupResults,
  isCollection,
  setupSteps,
  type SearchKind,
  type Track,
} from '~/utils/media';

const c = useDevice();
const m = useMusic();
const status = computed(() => statusLine(c));
const steps = computed(() => setupSteps(m.setup.value));
const searchCap = computed(() => c.cap('media.search'));
const openCap = computed(() => c.cap('media.open'));
const canOpenPlayer = computed(
  () =>
    m.setup.value.kind === 'player' || (m.setup.value.kind === 'chrome' && m.setup.value.installed),
);
const setupHelp = computed(() => {
  const s = m.setup.value;
  switch (s.kind) {
    case 'update':
      return "This Mac's MacPilot version can't control music yet. Update MacPilot on the Mac.";
    case 'chrome':
      return s.installed
        ? 'Music plays through YouTube Music in Chrome on your Mac.'
        : 'Music plays through YouTube Music in Google Chrome. Install Chrome on your Mac first.';
    case 'extension':
      return 'On the Mac, open MacPilot › Settings › Chrome and add the MacPilot extension to Chrome. The steps are shown there.';
    case 'signed_out':
      return 'Sign in to YouTube Music in Chrome on your Mac.';
    case 'incompatible':
      return s.message;
    default:
      return 'Music plays on your Mac, not on this phone.';
  }
});

// ---- Search ------------------------------------------------------------------
const query = ref('');
const results = ref<Track[] | null>(null);
const searchedFor = ref('');
const focused = ref(false);
const searching = computed(() => c.pending['media.search'] === true);
const showSkeleton = ref(false);
let skeletonTimer: ReturnType<typeof setTimeout> | null = null;
watch(searching, (s) => {
  if (skeletonTimer) clearTimeout(skeletonTimer);
  // Only for slow searches, so a fast answer does not flash a placeholder.
  if (s) skeletonTimer = setTimeout(() => (showSkeleton.value = true), 400);
  else showSkeleton.value = false;
});
onBeforeUnmount(() => skeletonTimer && clearTimeout(skeletonTimer));
const searchInput = ref<HTMLInputElement | null>(null);
const kind = ref<SearchKind>('all');
/** This Mac answers only songs (older MacPilot): the kind chips are hidden. */
const songsOnly = ref(false);
const searchNote = ref<string | null>(null);
async function search(q = query.value) {
  const t = q.trim();
  if (!t || searching.value) return;
  query.value = t;
  searchInput.value?.blur();
  m.remember(t);
  searchNote.value = null;
  const base = { query: t.slice(0, 200) };
  let o = await c.act(
    'media.search',
    'media.search',
    songsOnly.value ? base : { ...base, kind: kind.value },
  );
  if (!songsOnly.value && o.status !== 'succeeded' && o.error?.code === 'INVALID_PAYLOAD') {
    // An older Mac doesn't know `kind`: search songs the old way and say why.
    songsOnly.value = true;
    o = await c.act('media.search', 'media.search', base);
    searchNote.value =
      'Update MacPilot on the Mac (MacPilot menu › Update and Restart) to also find albums, artists and playlists.';
  }
  if (o.status === 'succeeded') {
    results.value = (o.result?.results as Track[] | undefined) ?? [];
    searchedFor.value = t;
    // Results without kinds come from an older extension: songs only.
    if (!songsOnly.value && results.value.length && results.value.every((r) => !r.kind))
      searchNote.value =
        'Reload the MacPilot extension in Chrome on the Mac to also find albums, artists and playlists.';
  }
}
watch(kind, () => {
  if (searchedFor.value) void search(searchedFor.value);
});
function clearSearch() {
  query.value = '';
  results.value = null;
  c.errors['media.search'] = null;
  searchInput.value?.blur();
}
const active = computed(() => focused.value || results.value !== null || !!query.value);
const top = computed(() => (kind.value === 'all' ? (results.value?.[0] ?? null) : null));
const groups = computed(() =>
  groupResults(kind.value === 'all' ? (results.value?.slice(1) ?? []) : (results.value ?? [])),
);
const nothingFound = computed(
  () =>
    ({
      all: 'Nothing found',
      songs: 'No songs found',
      albums: 'No albums found',
      artists: 'No artists found',
      playlists: 'No playlists found',
    })[kind.value],
);
const sheetTrack = ref<Track | null>(null);
function tapResult(t: Track) {
  if (isCollection(t)) void m.playCollection(t);
  else void m.playTrack(t);
}
const busy = computed(
  () => m.starting.value !== null || Object.values(m.opening).includes('opening'),
);

const error = computed(
  () =>
    ['media.playTrack', 'media.playCollection', 'media.open']
      .map((k) => c.errors[k])
      .find(Boolean) ?? null,
);
</script>

<template>
  <div class="flex flex-col gap-4">
    <MpLargeTitle title="Music" :subtitle="status.text" :tone="status.tone" />

    <p v-if="!c.ready.value && !c.state.value.media" class="px-1 text-[15px] text-text-2">
      Music controls appear when your Mac is connected.
    </p>

    <!-- Setup: what works, and the one step that is missing. -->
    <section
      v-else-if="!m.isReady.value"
      class="flex flex-col gap-3.5 rounded-tile bg-surface p-[18px]"
      aria-label="Music setup"
    >
      <div class="flex items-center gap-3">
        <span
          class="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-music-tint text-text"
        >
          <MpIcon name="music" size="size-[26px]" />
        </span>
        <div class="min-w-0">
          <h2 class="text-[18px] font-semibold">
            {{ steps.filter((s) => !s.done).length === 1 ? 'One step left' : 'Set up music' }}
          </h2>
          <p class="text-[13px] leading-snug text-text-2">{{ setupHelp }}</p>
        </div>
      </div>
      <ol class="overflow-hidden rounded-[14px] bg-surface-2">
        <li
          v-for="(s, i) in steps"
          :key="s.label"
          class="flex min-h-[50px] items-center gap-3 border-b border-border/50 px-3.5 text-[16px] last:border-0"
          :class="s.done ? 'text-text-2' : 'text-text'"
        >
          <span
            v-if="s.done"
            class="flex size-6 items-center justify-center rounded-full bg-success text-bg"
            aria-hidden="true"
            ><MpIcon name="check" size="size-3.5"
          /></span>
          <span
            v-else
            class="size-6 rounded-full border-2"
            :class="i === steps.findIndex((x) => !x.done) ? 'border-accent' : 'border-border'"
            aria-hidden="true"
          />
          <span
            ><span class="sr-only">{{ s.done ? 'Done: ' : 'To do: ' }}</span
            >{{ s.label }}</span
          >
        </li>
      </ol>
      <UiButton
        v-if="canOpenPlayer"
        :disabled="!openCap.enabled || c.pending['media.open']"
        @click="m.openOnMac"
      >
        {{ c.pending['media.open'] ? 'Opening on your Mac…' : 'Open YouTube Music on Mac' }}
      </UiButton>
      <p v-if="c.errors['media.open']" class="text-[14px] text-danger" role="alert">
        {{ c.errors['media.open'] }}
      </p>
    </section>

    <template v-else>
      <!-- Search -->
      <form class="flex items-center gap-2.5" role="search" @submit.prevent="search()">
        <label class="relative block flex-1">
          <span class="sr-only">Search YouTube Music</span>
          <MpIcon
            name="search"
            size="size-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-text-2"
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
            class="min-h-11 w-full rounded-xl bg-surface-2 pr-3 pl-10 text-[17px] outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            @focus="focused = true"
            @blur="focused = false"
          />
        </label>
        <button
          v-if="active"
          type="button"
          class="mp-press-text min-h-11 text-[17px] text-accent"
          @mousedown.prevent
          @click="clearSearch"
        >
          Cancel
        </button>
      </form>
      <p v-if="!searchCap.enabled && searchCap.note" class="-mt-2 px-1 text-[13px] text-text-2">
        {{ searchCap.note }}
      </p>
      <MpSegmented
        v-if="active && !songsOnly"
        v-model="kind"
        :options="SEARCH_KINDS"
        label="Show"
        data-testid="search-kinds"
      />
      <p v-if="searchNote" class="-mt-1 px-1 text-[13px] text-text-2">{{ searchNote }}</p>
      <p v-if="error" class="px-1 text-[14px] text-danger" role="alert">{{ error }}</p>

      <!-- Recent searches (this phone only) -->
      <section
        v-if="active && results === null && !searching && m.recent.value.length"
        aria-label="Recent searches"
      >
        <p class="mb-1.5 px-1 text-[13px] text-text-2">Recent</p>
        <ul class="overflow-hidden rounded-tile bg-surface">
          <li v-for="r in m.recent.value" :key="r" class="border-b border-border/50 last:border-0">
            <button
              class="mp-press-row flex min-h-12 w-full items-center gap-3 px-4 text-left text-[16px]"
              @mousedown.prevent
              @click="search(r)"
            >
              <MpIcon name="clock" size="size-[18px] text-text-3" />
              <span class="truncate">{{ r }}</span>
            </button>
          </li>
        </ul>
      </section>

      <UiNotice v-if="c.errors['media.search']" tone="danger">{{
        c.errors['media.search']
      }}</UiNotice>
      <div
        v-else-if="showSkeleton"
        class="flex flex-col gap-2"
        aria-busy="true"
        aria-label="Searching on your Mac"
      >
        <div v-for="i in 5" :key="i" class="flex items-center gap-3 px-3 py-2">
          <div class="size-11 animate-pulse rounded-lg bg-surface-2" />
          <div class="flex-1 space-y-2">
            <div class="h-3.5 w-2/3 animate-pulse rounded bg-surface-2" />
            <div class="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
          </div>
        </div>
      </div>

      <!-- Results -->
      <template v-else-if="results !== null">
        <p v-if="!results.length" class="px-1 text-[15px] text-text-2">
          {{ nothingFound }} for “{{ searchedFor }}”.
        </p>
        <template v-else>
          <section v-if="top" aria-label="Top result">
            <p class="mb-1.5 px-1 text-[13px] text-text-2">Top result</p>
            <div class="flex items-center gap-1 rounded-tile bg-surface pr-1">
              <button
                class="mp-press flex min-w-0 flex-1 items-center gap-3.5 p-3 text-left disabled:opacity-50"
                :disabled="
                  !m.control.value.enabled ||
                  (busy && m.starting.value?.id !== top.id && !m.opening[top.id])
                "
                :aria-label="`${top.kind === 'artist' ? 'Shuffle' : 'Play'} ${top.title} on your Mac`"
                @click="tapResult(top)"
              >
                <MpArtwork
                  :src="top.artworkUrl"
                  size="size-16"
                  :rounded="top.kind === 'artist' ? 'rounded-full' : 'rounded-[10px]'"
                />
                <span class="min-w-0 flex-1">
                  <span
                    class="block truncate text-[17px] font-semibold"
                    :class="
                      m.starting.value?.id === top.id || m.opening[top.id] ? 'text-accent' : ''
                    "
                    >{{ top.title }}</span
                  >
                  <span class="block truncate text-[14px] text-text-2">
                    {{
                      m.starting.value?.id === top.id
                        ? 'Starting on your Mac…'
                        : m.opening[top.id] === 'opening'
                          ? 'Opening on your Mac…'
                          : m.opening[top.id] === 'navigating'
                            ? 'Opening on the Mac. Tap again if it doesn’t start.'
                            : top.subtitle
                    }}
                  </span>
                </span>
                <span
                  class="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent"
                  aria-hidden="true"
                >
                  <MpIcon
                    :name="top.kind === 'artist' ? 'shuffle' : 'play'"
                    size="size-[18px] translate-x-px"
                  />
                </span>
              </button>
              <button
                v-if="!isCollection(top)"
                class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full text-text-2"
                :aria-label="`More for ${top.title}`"
                @click="sheetTrack = top"
              >
                <MpIcon name="more" size="size-5" />
              </button>
            </div>
          </section>
          <section v-for="g in groups" :key="g.title" :aria-label="g.title">
            <p class="mb-1.5 px-1 text-[13px] text-text-2">{{ g.title }}</p>
            <ul
              class="overflow-hidden rounded-tile bg-surface"
              :class="searching ? 'opacity-60' : ''"
            >
              <li
                v-for="t in g.items"
                :key="t.id"
                class="flex items-center border-b border-border/50 last:border-0"
              >
                <MpCollectionRow
                  v-if="isCollection(t)"
                  class="min-w-0 flex-1"
                  :track="t"
                  :state="m.opening[t.id]"
                  :disabled="!m.control.value.enabled || (busy && !m.opening[t.id])"
                  @play="m.playCollection(t)"
                />
                <template v-else>
                  <MpTrackRow
                    class="min-w-0 flex-1"
                    :track="t"
                    :pending="m.starting.value?.id === t.id"
                    :playing="m.isCurrent(t) && m.playing.value"
                    :disabled="!m.control.value.enabled || (busy && m.starting.value?.id !== t.id)"
                    @play="m.playTrack(t)"
                  />
                  <button
                    class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full text-text-2"
                    :aria-label="`More for ${t.title}`"
                    data-testid="result-more"
                    @click="sheetTrack = t"
                  >
                    <MpIcon name="more" size="size-5" />
                  </button>
                </template>
              </li>
            </ul>
          </section>
        </template>
      </template>

      <!-- Not searching: what's playing and what's next -->
      <template v-else-if="!active">
        <button
          class="mp-press flex flex-col gap-3 rounded-[20px] bg-music-tint p-3.5 text-left shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]"
          :aria-label="
            m.hasTrack.value ? `Now playing: ${m.session.value?.title}. Open player` : 'Open player'
          "
          @click="m.playerOpen.value = true"
        >
          <span class="flex items-center gap-3">
            <MpArtwork :src="m.session.value?.artworkUrl" size="size-16" rounded="rounded-[10px]" />
            <span class="min-w-0 flex-1">
              <span class="block text-[12px] tracking-[0.05em] text-text-2 uppercase">
                {{
                  m.starting.value
                    ? 'Starting…'
                    : m.hasTrack.value
                      ? 'Now playing'
                      : 'Nothing playing'
                }}
              </span>
              <span class="block truncate text-[17px] font-semibold">
                {{ m.starting.value?.title ?? m.session.value?.title ?? 'Search for a song' }}
              </span>
              <span class="block truncate text-[14px] text-text-2">{{
                m.session.value?.artist ?? ''
              }}</span>
            </span>
            <MpIcon name="chevron" size="size-5 text-text-3" />
          </span>
          <span
            v-if="m.hasTrack.value"
            class="block h-1 overflow-hidden rounded-full bg-text/15"
            aria-hidden="true"
          >
            <span
              class="block h-full origin-left bg-text transition-transform duration-300 ease-linear"
              :style="{ transform: `scaleX(${m.progress.value})` }"
            />
          </span>
        </button>

        <section v-if="m.upNext.value.length" aria-label="Up next">
          <div class="mb-1.5 flex items-center justify-between px-1">
            <p class="text-[13px] text-text-2">Up next</p>
            <button
              class="mp-press-text min-h-9 text-[15px] text-accent"
              @click="m.queueOpen.value = true"
            >
              See all
            </button>
          </div>
          <ul class="overflow-hidden rounded-tile bg-surface">
            <li
              v-for="t in m.upNext.value.slice(0, 5)"
              :key="`${t.id}:${t.title}`"
              class="border-b border-border/50 last:border-0"
            >
              <MpTrackRow
                :track="t"
                :pending="m.starting.value?.id === t.id"
                :disabled="
                  !m.control.value.enabled ||
                  (m.starting.value !== null && m.starting.value.id !== t.id)
                "
                @play="m.playTrack(t)"
              />
            </li>
          </ul>
        </section>
        <p v-else-if="m.queueError.value" class="px-1 text-[13px] text-text-2">
          {{ m.queueError.value }}
        </p>

        <p class="px-1 text-[13px] leading-snug text-text-3">
          Music plays on your Mac through YouTube Music in Chrome. Nothing is streamed to this
          phone.
        </p>
      </template>
    </template>
    <MpResultSheet :track="sheetTrack" @close="sheetTrack = null" />
  </div>
</template>
