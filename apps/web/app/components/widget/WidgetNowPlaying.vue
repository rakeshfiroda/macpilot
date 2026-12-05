<script setup lang="ts">
/** Control card for the Mac's music: what's playing, progress and transport. Opens the player. */
const c = useDevice();
const m = useMusic();
const subtitle = computed(() => {
  if (m.starting.value) return 'Waiting for your Mac';
  if (m.hasTrack.value) return m.session.value?.artist ?? '';
  if (!c.ready.value) return 'Your Mac is not connected';
  switch (m.setup.value.kind) {
    case 'chrome':
      return 'Open Chrome on the Mac to use YouTube Music';
    case 'extension':
      return 'Turn on the MacPilot Chrome extension';
    case 'update':
      return 'Update MacPilot on the Mac';
    case 'incompatible':
      return 'YouTube Music needs a MacPilot update';
    default:
      return 'Search for a song on the Music tab';
  }
});
const error = computed(() => c.errors['media.toggle'] ?? c.errors['media.next'] ?? null);
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-[20px] bg-music-tint p-3.5 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]"
    aria-label="Now playing"
  >
    <button
      class="mp-press flex min-w-0 items-center gap-3 text-left"
      :aria-label="
        m.hasTrack.value ? `Now playing: ${m.session.value?.title}. Open player` : 'Open player'
      "
      @click="
        m.isReady.value
          ? (m.playerOpen.value = true)
          : navigateTo(`/devices/${$route.params.id}/media`)
      "
    >
      <MpArtwork
        :src="m.hasTrack.value ? m.session.value?.artworkUrl : null"
        size="size-14"
        rounded="rounded-[10px]"
      />
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5 text-[12px] tracking-[0.05em] text-text-2 uppercase">
          <span v-if="m.playing.value" class="flex h-3 items-end gap-px" aria-hidden="true">
            <span
              v-for="i in 3"
              :key="i"
              class="mp-eq w-[3px] rounded-full bg-accent"
              :style="{ animationDelay: `${i * -0.3}s` }"
            />
          </span>
          {{ m.starting.value ? 'Starting…' : 'Now playing' }}
        </span>
        <span class="block truncate text-[17px] font-semibold">
          {{
            m.starting.value?.title ??
            (m.hasTrack.value ? m.session.value?.title : 'Nothing playing')
          }}
        </span>
        <span class="block truncate text-[14px] text-text-2">{{ subtitle }}</span>
      </span>
    </button>
    <template v-if="m.hasTrack.value">
      <span class="block h-1 overflow-hidden rounded-full bg-text/15" aria-hidden="true">
        <span
          class="block h-full origin-left bg-text transition-transform duration-300 ease-linear"
          :style="{ transform: `scaleX(${m.progress.value})` }"
        />
      </span>
      <div class="flex items-center justify-around">
        <button
          class="mp-press flex size-12 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!m.canControl.value"
          aria-label="Previous song"
          @click="m.previous"
        >
          <MpIcon name="previous" size="size-7" />
        </button>
        <button
          class="mp-press relative flex size-[52px] items-center justify-center rounded-full bg-text text-music-tint disabled:opacity-30"
          :disabled="!m.canControl.value"
          :aria-label="m.playing.value ? 'Pause' : 'Play'"
          :aria-busy="m.togglePending.value || undefined"
          @click="m.toggle"
        >
          <span v-if="m.togglePending.value" class="mp-ring -inset-1" aria-hidden="true" />
          <MpIcon
            :name="m.playing.value ? 'pause-solid' : 'play'"
            size="size-6"
            :class="m.playing.value ? '' : 'translate-x-px'"
          />
        </button>
        <button
          class="mp-press flex size-12 items-center justify-center rounded-full disabled:opacity-30"
          :disabled="!m.canControl.value"
          aria-label="Next song"
          @click="m.next"
        >
          <MpIcon name="next" size="size-7" />
        </button>
      </div>
    </template>
    <p v-if="error" class="text-[13px] text-danger" role="alert">{{ error }}</p>
  </section>
</template>
