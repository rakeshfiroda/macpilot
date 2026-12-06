<script setup lang="ts">
/**
 * "MacPilot app" group (iOS Software Update style): which build is running and whether a newer
 * one is live. The button is always there: Update when a newer build is live, otherwise Reload
 * app, which does the same fresh load (so it works even when the check didn't run).
 */
import { buildDate } from '~/utils/build';

const u = useAppUpdate();
const built = buildDate(u.current.time);
const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 15_000)));
onBeforeUnmount(() => tick && clearInterval(tick));

const footer = computed(() => {
  const since = u.checkedAt.value === null ? null : now.value - u.checkedAt.value;
  const checked =
    since === null ? '' : since < 10_000 ? 'Checked just now. ' : `Checked ${ago(since)}. `;
  return `${checked}${available.value ? 'Update' : 'Reload app'} loads the newest MacPilot; you stay signed in.`;
});
const available = computed(() => u.status.value === 'available');
const busy = computed(() => u.status.value === 'updating');
const statusLine = computed(() => {
  switch (u.status.value) {
    case 'available':
      return `Version ${u.latest.value?.sha ?? ''} is ready`;
    case 'checking':
      return 'Checking for updates…';
    case 'updating':
      return 'Loading the newest version…';
    case 'error':
      return "Couldn't check for updates";
    case 'current':
      return 'Up to date';
    default:
      return `Built ${built}`;
  }
});
</script>

<template>
  <MpGroup title="MacPilot app" :footer="footer">
    <div class="flex min-h-[64px] items-center gap-3 px-4 py-2.5" data-testid="app-version">
      <img src="/icon.svg" alt="" class="size-[30px] shrink-0 rounded-[7px]" />
      <div class="min-w-0 flex-1">
        <p class="text-[16px] leading-tight">Version {{ u.current.sha }}</p>
        <p
          class="mt-0.5 truncate text-[13px] leading-tight"
          :class="
            available
              ? 'font-medium text-accent'
              : u.status.value === 'current'
                ? 'text-success'
                : 'text-text-3'
          "
          role="status"
        >
          {{ statusLine }}
        </p>
      </div>
      <button
        type="button"
        class="mp-press flex min-h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-semibold"
        :class="available || busy ? 'bg-accent text-on-accent' : 'bg-accent/15 text-accent'"
        :disabled="busy"
        @click="u.updateNow()"
      >
        <span
          v-if="busy"
          class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
          aria-hidden="true"
        />
        {{ busy ? 'Updating…' : available ? 'Update' : 'Reload app' }}
      </button>
    </div>
  </MpGroup>
</template>
