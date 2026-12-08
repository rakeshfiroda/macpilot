<script setup lang="ts">
/**
 * Full-screen Now Playing for the Mac's music. Every value is the Mac's; play/pause shows the
 * requested state at once with a ring until the Mac confirms. Swipe down to close.
 */
const c = useDevice();
const m = useMusic();
const s = computed(() => m.session.value);
const deviceName = computed(() => c.state.value.device?.name ?? 'your Mac');
const outputName = computed(() => c.state.value.audio?.output?.deviceName ?? null);
const canPickOutput = computed(
  () =>
    c.cap('audio.output.select').enabled && (c.state.value.audio?.output?.devices?.length ?? 0) > 1,
);
const picking = ref(false);
const openCap = computed(() => c.cap('media.open'));
const art = ref<HTMLElement | null>(null);
useArtworkMorph(m.playerOpen, art, () => (m.hasTrack.value ? s.value?.artworkUrl : null));

const error = computed(
  () =>
    ['media.toggle', 'media.next', 'media.previous', 'media.seek', 'media.repeat', 'media.open']
      .map((k) => c.errors[k])
      .find(Boolean) ?? null,
);
const status = computed(() => {
  if (!c.ready.value) return 'Your Mac is not connected';
  if (m.togglePending.value || c.pending['media.next'] || c.pending['media.previous'])
    return 'Sending to your Mac…';
  return c.latency.value === null
    ? 'Connected'
    : `Connected · Mac answers in ${c.latency.value} ms`;
});
</script>

<template>
  <MpSheet
    :open="m.playerOpen.value"
    title="Now Playing"
    hide-header
    full
    panel-class="bg-music-tint px-6 pt-1 text-text"
    @close="m.playerOpen.value = false"
  >
    <!-- Soft colour from the artwork: the image itself, blurred (no pixel reading). -->
    <div class="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <img
        v-if="s?.artworkUrl"
        :src="s.artworkUrl"
        alt=""
        class="size-full scale-150 object-cover opacity-45 blur-3xl"
        referrerpolicy="no-referrer"
      />
      <div class="absolute inset-0 bg-music-tint/60" />
    </div>

    <div class="relative flex min-h-[calc(100dvh-6rem)] flex-col">
      <div class="flex h-11 items-center justify-between">
        <button
          class="mp-press -ml-2 flex size-11 items-center justify-center rounded-full text-text-2"
          aria-label="Close Now Playing"
          @click="m.playerOpen.value = false"
        >
          <MpIcon name="chevron-down" size="size-6" />
        </button>
        <div class="min-w-0 text-center">
          <p class="text-[11px] tracking-[0.06em] text-text-2 uppercase">Playing on</p>
          <p class="truncate text-[13px] font-semibold">{{ deviceName }}</p>
        </div>
        <button
          class="mp-press -mr-2 flex size-11 items-center justify-center rounded-full text-text-2 disabled:opacity-30"
          :disabled="!openCap.enabled || c.pending['media.open']"
          aria-label="Show YouTube Music on the Mac"
          @click="m.openOnMac"
        >
          <MpIcon name="display" size="size-[22px]" />
        </button>
      </div>

      <div class="flex justify-center pt-6">
        <div
          ref="art"
          class="w-full max-w-[20rem] transition-transform duration-[420ms] [transition-timing-function:var(--ease-drawer)]"
          :class="m.playing.value || !m.hasTrack.value ? 'scale-100' : 'scale-[0.86]'"
        >
          <MpArtwork
            :src="s?.artworkUrl"
            size="aspect-square w-full"
            rounded="rounded-2xl shadow-[0_24px_48px_rgb(0_0_0/0.45)] outline outline-1 -outline-offset-1 outline-white/10"
          />
        </div>
      </div>

      <div class="flex items-end justify-between gap-3 pt-7">
        <div class="min-w-0">
          <h2 class="truncate text-[22px] font-bold tracking-[-0.02em]">
            {{ m.hasTrack.value ? s?.title : 'Nothing playing' }}
          </h2>
          <p class="truncate text-[17px] text-text-2">
            {{
              m.hasTrack.value
                ? [s?.artist, s?.album].filter(Boolean).join(' · ')
                : 'Search for a song on the Music tab.'
            }}
          </p>
        </div>
        <span class="shrink-0 rounded-full border border-text/15 px-2 py-1 text-[11px] text-text-2"
          >YouTube Music</span
        >
      </div>

      <MpSeekBar
        class="mt-4"
        :position="m.hasTrack.value ? m.position.value : null"
        :duration="m.hasTrack.value ? m.duration.value : null"
        :disabled="!m.canControl.value || s?.supports?.seek !== true"
        :pending="c.pending['media.seek']"
        @seek="m.seek"
      />

      <div class="flex items-center justify-between px-4 pt-3">
        <button
          class="mp-press flex size-16 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!m.canControl.value"
          aria-label="Previous"
          @click="m.previous"
        >
          <MpIcon name="previous" size="size-9" />
        </button>
        <button
          class="mp-press relative flex size-20 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!m.canControl.value"
          :aria-label="m.playing.value ? 'Pause' : 'Play'"
          :aria-busy="m.togglePending.value || undefined"
          @click="m.toggle"
        >
          <span v-if="m.togglePending.value" class="mp-ring inset-1" aria-hidden="true" />
          <MpIcon
            :name="m.playing.value ? 'pause-solid' : 'play'"
            size="size-11"
            :class="m.playing.value ? '' : 'translate-x-[2px]'"
          />
        </button>
        <button
          class="mp-press flex size-16 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!m.canControl.value"
          aria-label="Next"
          @click="m.next"
        >
          <MpIcon name="next" size="size-9" />
        </button>
      </div>

      <MpSlider
        class="mt-5"
        label="Mac volume"
        :value="c.outputVolume.value.value"
        :disabled="!c.cap('audio.output.volume').enabled"
        :dimmed="c.state.value.audio?.output?.muted === true"
        @input="c.outputVolume.drag"
        @commit="c.outputVolume.commit"
        level="speaker"
      />

      <div class="mt-5 flex items-center justify-between gap-2">
        <button
          class="mp-press flex size-11 items-center justify-center rounded-[10px] disabled:opacity-30"
          :class="
            m.repeat.value && m.repeat.value !== 'off' ? 'bg-text/15 text-text' : 'text-text-2'
          "
          :disabled="!m.canRepeat.value || c.pending['media.repeat']"
          :aria-label="`${m.repeatLabel.value}. Change repeat`"
          @click="m.cycleRepeat"
        >
          <MpIcon :name="m.repeat.value === 'one' ? 'repeat-one' : 'repeat'" size="size-5" />
        </button>
        <button
          v-if="outputName"
          class="mp-press flex h-9 min-w-0 items-center gap-2 rounded-full bg-text/10 px-3.5 text-[13px] text-text-2 disabled:opacity-70"
          :disabled="!canPickOutput"
          :aria-label="`Sound output: ${outputName}. Change`"
          @click="picking = true"
        >
          <MpIcon name="speaker" size="size-4 shrink-0" />
          <span class="truncate">{{ outputName }}</span>
        </button>
        <div class="flex items-center">
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full disabled:opacity-30"
            :class="m.sleepTimer.value ? 'bg-text/15 text-text' : 'text-text-2'"
            :disabled="!m.isReady.value"
            :aria-label="
              m.sleepText.value ? `Sleep timer: ${m.sleepText.value}. Change` : 'Sleep timer'
            "
            data-testid="sleep-button"
            @click="m.sleepOpen.value = true"
          >
            <MpIcon name="moon" size="size-5" />
          </button>
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full disabled:opacity-30"
            :disabled="!m.isReady.value"
            aria-label="Up Next"
            @click="m.queueOpen.value = true"
          >
            <MpIcon name="queue" size="size-[22px]" />
          </button>
        </div>
      </div>
      <p
        v-if="m.sleepText.value"
        class="mt-2 flex items-center justify-center gap-1.5 text-[13px] text-text-2 tabular-nums"
        role="status"
      >
        <MpIcon name="moon" size="size-3.5" />{{ m.sleepText.value }}
      </p>

      <div class="mt-auto pt-6 text-center">
        <p v-if="error" class="text-[13px] text-danger" role="alert">{{ error }}</p>
        <p
          v-else-if="!m.control.value.enabled && m.control.value.note"
          class="text-[13px] text-text-2"
        >
          {{ m.control.value.note }}
        </p>
        <p v-else-if="s?.message" class="text-[13px] text-text-2">{{ s.message }}</p>
        <p
          v-else
          class="flex items-center justify-center gap-1.5 text-[12px] text-text-2"
          role="status"
        >
          <span
            class="size-1.5 rounded-full"
            :class="c.ready.value ? 'bg-success' : 'bg-warning'"
            aria-hidden="true"
          />{{ status }}
        </p>
      </div>
    </div>
    <MpOutputPicker :open="picking" scope="output" @close="picking = false" />
    <MpUpNext />
    <MpSleepTimerSheet />
  </MpSheet>
</template>
