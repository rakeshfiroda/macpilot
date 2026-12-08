<script setup lang="ts">
import { KIND_LABEL, type Track } from '~/utils/media';

/** An album, artist or playlist in search results. Tapping plays it on the Mac. */
const props = defineProps<{
  track: Track;
  state?: 'opening' | 'navigating';
  disabled?: boolean;
}>();
defineEmits<{ play: [] }>();
const kind = computed(() => (props.track.kind ? KIND_LABEL[props.track.kind] : ''));
const verb = computed(() => (props.track.kind === 'artist' ? 'Shuffle' : 'Play'));
</script>

<template>
  <button
    class="mp-press-row flex min-h-[64px] w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-50"
    :disabled="disabled"
    :aria-label="`${verb} ${kind.toLowerCase()} ${track.title} on the Mac`"
    @click="$emit('play')"
  >
    <MpArtwork
      :src="track.artworkUrl"
      :rounded="track.kind === 'artist' ? 'rounded-full' : 'rounded-lg'"
    />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-[16px]" :class="state ? 'text-accent' : ''">{{
        track.title
      }}</span>
      <span class="block truncate text-[13px] text-text-2">{{
        state === 'navigating'
          ? 'Opening on the Mac. It plays once the page loads; tap again if it doesn’t.'
          : track.subtitle || kind
      }}</span>
    </span>
    <span v-if="state === 'opening'" class="shrink-0 text-[13px] text-accent" role="status"
      >Opening…</span
    >
    <span
      v-else
      class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text-2"
      aria-hidden="true"
    >
      <MpIcon :name="track.kind === 'artist' ? 'shuffle' : 'play'" size="size-[15px]" />
    </span>
  </button>
</template>
