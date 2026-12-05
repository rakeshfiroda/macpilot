<script setup lang="ts">
/** Compact player: what's playing on the Mac, play/pause and next. Opens the Media tab. */
import { livePosition, mediaSetup } from '~/utils/media';

const c = useDevice();
const route = useRoute();
const session = computed(() => c.state.value.media?.session);
const setup = computed(() => mediaSetup(c.state.value));
const control = computed(() => c.cap('media.control'));
const hasTrack = computed(() => setup.value.kind === 'ready' && !!session.value?.title);
const canControl = computed(() => control.value.enabled && hasTrack.value);
const playing = computed(
  () =>
    c.ready.value &&
    ((c.intents['media.toggle'] as boolean | undefined) ?? session.value?.playing === true),
);
const mediaPath = computed(() => `/devices/${route.params.id}/media`);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
watch(
  playing,
  (p) => {
    if (p && !tick) tick = setInterval(() => (now.value = Date.now()), 1000);
    else if (!p && tick) {
      clearInterval(tick);
      tick = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => tick && clearInterval(tick));
const progress = computed(() => {
  const d = session.value?.durationSeconds;
  const p = livePosition(session.value, now.value);
  return d && p != null ? Math.min(1, p / d) : 0;
});

const subtitle = computed(() => {
  if (hasTrack.value)
    return [session.value?.artist, session.value?.album].filter(Boolean).join(' · ');
  if (!c.ready.value) return 'Available when your Mac is connected';
  switch (setup.value.kind) {
    case 'chrome':
      return 'Open Chrome on the Mac to use YouTube Music';
    case 'extension':
      return 'Turn on the MacPilot Chrome extension';
    case 'update':
      return 'Update MacPilot on the Mac';
    case 'incompatible':
      return 'YouTube Music needs a MacPilot update';
    default:
      return 'Search for a song in Media';
  }
});
const error = computed(() => c.errors['media.toggle'] ?? c.errors['media.next'] ?? null);
function toggle() {
  if (c.pending['media.toggle']) return;
  const want = !playing.value;
  void c.actIntent('media.toggle', want, want ? 'media.play' : 'media.pause', {});
}
</script>

<template>
  <UiCard class="relative overflow-hidden">
    <div class="flex items-center gap-3">
      <NuxtLink :to="mediaPath" class="mp-press flex min-w-0 flex-1 items-center gap-3">
        <MpArtwork
          :src="hasTrack ? session?.artworkUrl : null"
          size="size-14"
          rounded="rounded-xl"
        />
        <div class="min-w-0">
          <p class="flex items-center gap-1.5 text-[13px] font-medium text-text-3">
            <span v-if="playing" class="flex h-3 w-3 items-end gap-px" aria-hidden="true">
              <span
                v-for="i in 3"
                :key="i"
                class="mp-eq w-[3px] rounded-full bg-accent"
                :style="{ animationDelay: `${i * -0.3}s` }"
              />
            </span>
            Now Playing
          </p>
          <p class="truncate text-[16px] font-semibold">
            {{ hasTrack ? session?.title : 'Nothing playing' }}
          </p>
          <p class="truncate text-[14px] text-text-2">{{ subtitle }}</p>
        </div>
      </NuxtLink>
      <div class="flex shrink-0 items-center">
        <button
          class="mp-press relative flex size-12 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!canControl"
          :aria-label="playing ? 'Pause' : 'Play'"
          :aria-busy="c.pending['media.toggle'] || undefined"
          @click="toggle"
        >
          <span v-if="c.pending['media.toggle']" class="mp-ring inset-0.5" aria-hidden="true" />
          <MpIcon :name="playing ? 'pause-solid' : 'play'" size="size-7" />
        </button>
        <button
          class="mp-press flex size-11 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!canControl || c.pending['media.next']"
          aria-label="Next song"
          @click="c.act('media.next', 'media.next', {})"
        >
          <MpIcon name="next" size="size-6" />
        </button>
      </div>
    </div>
    <p v-if="error" class="mt-2 text-[14px] text-danger" role="alert">{{ error }}</p>
    <div
      v-if="hasTrack"
      class="absolute inset-x-0 bottom-0 h-[3px] bg-surface-2"
      aria-hidden="true"
    >
      <div
        class="h-full origin-left bg-text/70 transition-transform duration-1000 ease-linear"
        :style="{ transform: `scaleX(${progress})` }"
      />
    </div>
  </UiCard>
</template>
