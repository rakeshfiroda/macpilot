<script setup lang="ts">
/** Docked mini player above the tab bar. Tap to open Now Playing. */
const m = useMusic();
const title = computed(() =>
  m.starting.value ? `Starting “${m.starting.value.title}”…` : (m.session.value?.title ?? ''),
);
const subtitle = computed(() =>
  m.starting.value ? 'Waiting for your Mac' : (m.session.value?.artist ?? ''),
);
</script>

<template>
  <div
    class="fixed inset-x-2 z-30 mx-auto max-w-[27rem]"
    :style="{ bottom: 'calc(3.5rem + env(safe-area-inset-bottom) + 0.5rem)' }"
  >
    <div
      class="relative flex h-16 items-center gap-3 overflow-hidden rounded-2xl bg-surface-2 pr-1 pl-2.5 shadow-[0_10px_30px_rgb(0_0_0/0.45),0_0_0_1px_rgb(255_255_255/0.06)]"
    >
      <button
        class="mp-press flex min-w-0 flex-1 items-center gap-3 text-left"
        aria-label="Open Now Playing"
        @click="m.playerOpen.value = true"
      >
        <MpArtwork
          data-mini-art
          :src="m.session.value?.artworkUrl"
          size="size-11"
          rounded="rounded-lg"
        />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[15px] font-semibold">{{ title }}</span>
          <span class="block truncate text-[13px] text-text-2">{{ subtitle }}</span>
        </span>
      </button>
      <button
        class="mp-press relative flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30"
        :disabled="!m.canControl.value"
        :aria-label="m.playing.value ? 'Pause' : 'Play'"
        :aria-busy="m.togglePending.value || undefined"
        @click="m.toggle"
      >
        <span v-if="m.togglePending.value" class="mp-ring inset-0.5" aria-hidden="true" />
        <MpIcon :name="m.playing.value ? 'pause-solid' : 'play'" size="size-6" />
      </button>
      <button
        class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30"
        :disabled="!m.canControl.value"
        aria-label="Next song"
        @click="m.next"
      >
        <MpIcon name="next" size="size-6" />
      </button>
      <span
        class="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-accent transition-transform duration-300 ease-linear"
        :style="{ transform: `scaleX(${m.progress.value})` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>
