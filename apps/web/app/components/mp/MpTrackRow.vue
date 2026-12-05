<script setup lang="ts">
import type { Track } from '~/utils/media';

/** One song in search results or the queue. Tapping plays it on the Mac. */
defineProps<{
  track: Track;
  pending?: boolean;
  playing?: boolean;
  disabled?: boolean;
}>();
defineEmits<{ play: [] }>();
</script>

<template>
  <button
    class="mp-press-row flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-50"
    :disabled="disabled"
    :aria-label="`Play ${track.title}${track.subtitle ? `, ${track.subtitle}` : ''} on the Mac`"
    @click="$emit('play')"
  >
    <MpArtwork :src="track.artworkUrl" />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-[16px]" :class="playing || pending ? 'text-accent' : ''">{{
        track.title
      }}</span>
      <span class="block truncate text-[13px] text-text-2">{{ track.subtitle }}</span>
    </span>
    <span v-if="pending" class="shrink-0 text-[13px] text-accent" role="status">Starting…</span>
    <span v-else-if="playing" class="flex h-4 shrink-0 items-end gap-0.5" aria-label="Now playing">
      <span
        v-for="i in 3"
        :key="i"
        class="mp-eq w-[3px] rounded-full bg-accent"
        :style="{ animationDelay: `${i * 120}ms` }"
      />
    </span>
    <span
      v-else-if="track.durationSeconds != null"
      class="shrink-0 text-[13px] tabular-nums text-text-3"
      >{{ formatTime(track.durationSeconds) }}</span
    >
  </button>
</template>
