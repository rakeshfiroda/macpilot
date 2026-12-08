<script setup lang="ts">
import type { Track } from '~/utils/media';

/** Actions for one song in the search results: play it now, next, or at the end of Up Next. */
const props = defineProps<{ track: Track | null }>();
const emit = defineEmits<{ close: [] }>();
const c = useDevice();
const m = useMusic();
const busy = ref<'next' | 'end' | null>(null);
const outcome = ref<{ ok: boolean; text: string } | null>(null);
const queueAvailable = computed(() => m.control.value.enabled && !busy.value);

watch(
  () => props.track?.id,
  () => {
    outcome.value = null;
    busy.value = null;
  },
);

async function add(position: 'next' | 'end') {
  if (!props.track || busy.value) return;
  busy.value = position;
  outcome.value = null;
  outcome.value = await m.queueAdd(props.track, position);
  busy.value = null;
}
function playNow() {
  if (!props.track) return;
  void m.playTrack(props.track);
  emit('close');
}
</script>

<template>
  <MpSheet
    :open="track !== null"
    :title="track?.title ?? 'Song'"
    hide-header
    @close="emit('close')"
  >
    <div v-if="track" class="flex items-center gap-3 pb-4" data-testid="result-sheet">
      <MpArtwork :src="track.artworkUrl" size="size-14" rounded="rounded-[10px]" />
      <div class="min-w-0">
        <h2 class="truncate text-[18px] font-semibold">{{ track.title }}</h2>
        <p class="truncate text-[14px] text-text-2">{{ track.subtitle }}</p>
      </div>
    </div>
    <ul class="overflow-hidden rounded-[14px] bg-surface-2">
      <li class="border-b border-border/50">
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-[16px] disabled:opacity-50"
          :disabled="!m.control.value.enabled || m.starting.value !== null"
          data-autofocus
          @click="playNow"
        >
          <MpIcon name="play" size="size-[18px]" /> Play now
        </button>
      </li>
      <li class="border-b border-border/50">
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-[16px] disabled:opacity-50"
          :disabled="!queueAvailable"
          @click="add('next')"
        >
          <MpIcon name="play-next" size="size-5" />
          <span class="flex-1">Play next</span>
          <span v-if="busy === 'next'" class="text-[13px] text-accent" role="status">Adding…</span>
        </button>
      </li>
      <li>
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-[16px] disabled:opacity-50"
          :disabled="!queueAvailable"
          @click="add('end')"
        >
          <MpIcon name="queue-add" size="size-5" />
          <span class="flex-1">Add to queue</span>
          <span v-if="busy === 'end'" class="text-[13px] text-accent" role="status">Adding…</span>
        </button>
      </li>
    </ul>
    <MpCollapse :show="outcome !== null">
      <p
        class="px-1 pt-3 text-[14px]"
        :class="outcome?.ok ? 'text-text-2' : 'text-danger'"
        :role="outcome?.ok ? 'status' : 'alert'"
      >
        <MpIcon v-if="outcome?.ok" name="check" size="size-4 inline -mt-0.5 mr-1 text-success" />{{
          outcome?.text
        }}
      </p>
    </MpCollapse>
    <p
      v-if="!m.control.value.enabled && m.control.value.note"
      class="px-1 pt-3 text-[13px] text-text-2"
    >
      {{ m.control.value.note }}
    </p>
    <p v-else-if="!c.ready.value" class="px-1 pt-3 text-[13px] text-text-2">
      Your Mac is not connected.
    </p>
  </MpSheet>
</template>
