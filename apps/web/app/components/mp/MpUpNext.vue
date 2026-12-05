<script setup lang="ts">
/** Up Next: the YouTube Music queue on the Mac. Tapping a song plays it there. */
const c = useDevice();
const m = useMusic();
watch(
  () => m.queueOpen.value,
  (o) => o && void m.loadQueue(),
);
</script>

<template>
  <MpSheet :open="m.queueOpen.value" title="Up Next" hide-header @close="m.queueOpen.value = false">
    <div class="flex items-center justify-between">
      <h2 class="text-[22px] font-bold tracking-[-0.02em]">Up Next</h2>
      <button
        class="mp-press-text min-h-11 px-1 text-[17px] font-semibold text-accent"
        data-autofocus
        @click="m.queueOpen.value = false"
      >
        Done
      </button>
    </div>

    <template v-if="m.hasTrack.value">
      <p class="mt-2 mb-2 text-[13px] text-text-2">Now playing</p>
      <div class="flex items-center gap-3 rounded-[14px] bg-surface-2 p-2.5">
        <MpArtwork :src="m.session.value?.artworkUrl" size="size-[52px]" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[16px] font-semibold">{{ m.session.value?.title }}</span>
          <span class="block truncate text-[13px] text-text-2">{{ m.session.value?.artist }}</span>
        </span>
        <span v-if="m.playing.value" class="mr-1.5 flex h-4 items-end gap-0.5" aria-label="Playing">
          <span
            v-for="i in 4"
            :key="i"
            class="mp-eq w-[3px] rounded-full bg-accent"
            :style="{ animationDelay: `${i * -0.22}s` }"
          />
        </span>
      </div>
    </template>

    <div class="mt-5 mb-1 flex items-center justify-between gap-2">
      <p class="text-[13px] text-text-2">
        {{
          m.upNext.value.length
            ? `Next from your queue · ${m.upNext.value.length} songs`
            : 'Next from your queue'
        }}
      </p>
      <button
        class="mp-press flex h-[30px] items-center gap-1.5 rounded-full bg-surface-2 px-3 text-[13px] disabled:opacity-40"
        :disabled="!m.canRepeat.value || c.pending['media.repeat']"
        :aria-label="`${m.repeatLabel.value}. Change repeat`"
        @click="m.cycleRepeat"
      >
        <MpIcon :name="m.repeat.value === 'one' ? 'repeat-one' : 'repeat'" size="size-3.5" />
        {{ { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[m.repeat.value ?? 'off'] }}
      </button>
    </div>

    <p v-if="m.queueError.value" class="py-6 text-center text-[14px] text-text-2">
      {{ m.queueError.value }}
    </p>
    <p
      v-else-if="m.queue.value && !m.upNext.value.length"
      class="py-6 text-center text-[14px] text-text-2"
    >
      Nothing queued after this song.
    </p>
    <ol v-else-if="m.queue.value" class="-mx-2">
      <li
        v-for="(t, i) in m.upNext.value"
        :key="`${t.id}:${t.title}`"
        class="mp-rise flex items-center border-b border-border/50 last:border-0"
        :style="{ animationDelay: `${Math.min(i, 8) * 30}ms` }"
      >
        <span class="w-6 shrink-0 text-right text-[13px] text-text-3 tabular-nums">{{
          i + 1
        }}</span>
        <MpTrackRow
          class="flex-1"
          :track="t"
          :pending="m.starting.value?.id === t.id"
          :disabled="
            !m.control.value.enabled || (m.starting.value !== null && m.starting.value.id !== t.id)
          "
          @play="m.playTrack(t)"
        />
      </li>
    </ol>
    <div v-else class="flex flex-col gap-2 py-2" aria-busy="true" aria-label="Loading the queue">
      <div v-for="i in 4" :key="i" class="flex items-center gap-3 px-1 py-1.5">
        <div class="size-11 animate-pulse rounded-lg bg-surface-2" />
        <div class="h-3.5 flex-1 animate-pulse rounded bg-surface-2" />
      </div>
    </div>
    <p class="mt-3 text-center text-[13px] text-text-3">Tap a song to play it on your Mac</p>
  </MpSheet>
</template>
