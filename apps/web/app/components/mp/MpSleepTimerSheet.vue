<script setup lang="ts">
import { SLEEP_MINUTES } from '~/utils/media';
import { musicFailure } from '~/composables/useMusic';

/** Music sleep timer. The Mac keeps it, so it works with this phone locked or closed. */
const c = useDevice();
const m = useMusic();
const choice = ref<number | 'endOfTrack' | 'cancel' | null>(null);
const error = ref<string | null>(null);
const enabled = computed(() => c.ready.value && m.control.value.enabled);

async function pick(v: number | 'endOfTrack' | 'cancel') {
  if (choice.value !== null) return;
  choice.value = v;
  error.value = null;
  const o = await m.setSleepTimer(v);
  choice.value = null;
  if (o.status === 'succeeded') m.sleepOpen.value = false;
  else error.value = musicFailure(o);
}
const isEnd = computed(() => m.sleepTimer.value?.endOfTrack === true);
</script>

<template>
  <MpSheet
    :open="m.sleepOpen.value"
    title="Sleep timer"
    description="Pauses the music on your Mac. The Mac keeps the timer, so you can lock this phone."
    @close="m.sleepOpen.value = false"
  >
    <p
      v-if="m.sleepText.value"
      class="mb-3 flex items-center gap-2 rounded-[14px] bg-surface-2 px-4 py-3 text-[16px] tabular-nums"
      role="status"
      data-testid="sleep-countdown"
    >
      <MpIcon name="moon" size="size-5 text-accent" />{{ m.sleepText.value }}
    </p>
    <ul class="overflow-hidden rounded-[14px] bg-surface-2">
      <li v-for="min in SLEEP_MINUTES" :key="min" class="border-b border-border/50">
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center px-4 text-left text-[16px] disabled:opacity-50"
          :disabled="!enabled || choice !== null"
          @click="pick(min)"
        >
          <span class="flex-1">{{ min }} minutes</span>
          <span v-if="choice === min" class="text-[13px] text-accent" role="status">Setting…</span>
        </button>
      </li>
      <li class="border-b border-border/50">
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center px-4 text-left text-[16px] disabled:opacity-50"
          :disabled="!enabled || choice !== null || !m.hasTrack.value"
          @click="pick('endOfTrack')"
        >
          <span class="flex-1">End of this song</span>
          <span v-if="choice === 'endOfTrack'" class="text-[13px] text-accent" role="status"
            >Setting…</span
          >
          <MpIcon v-else-if="isEnd" name="check" size="size-5 text-accent" />
        </button>
      </li>
      <li>
        <button
          class="mp-press-row flex min-h-[52px] w-full items-center px-4 text-left text-[16px] disabled:opacity-50"
          :class="m.sleepTimer.value ? 'text-danger' : ''"
          :disabled="!enabled || choice !== null || !m.sleepTimer.value"
          @click="pick('cancel')"
        >
          <span class="flex-1">Turn off</span>
        </button>
      </li>
    </ul>
    <p class="px-1 pt-3 text-[13px] leading-snug text-text-3">
      “End of this song” may let the next song play for a second before pausing. Quitting MacPilot
      on the Mac clears the timer.
    </p>
    <p v-if="error" class="px-1 pt-2 text-[14px] text-danger" role="alert">{{ error }}</p>
    <p v-else-if="!enabled && m.control.value.note" class="px-1 pt-2 text-[13px] text-text-2">
      {{ m.control.value.note }}
    </p>
  </MpSheet>
</template>
