<script setup lang="ts">
/**
 * "MacPilot app" group (iOS Software Update style): which build is running, whether a newer one is
 * live, and one button to update. Updating keeps sign-in and settings.
 */
import { buildDate } from '~/utils/build';

const u = useAppUpdate();
const built = buildDate(u.current.time);
const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 15_000)));
onBeforeUnmount(() => tick && clearInterval(tick));

const footer = computed(() => {
  const s = u.status.value;
  if (s === 'available' && u.latest.value)
    return `Version ${u.latest.value.sha} is ready (${buildDate(u.latest.value.time)}). Updating keeps you signed in.`;
  if (s === 'error') return "Couldn't reach MacPilot to check for updates.";
  if (u.checkedAt.value) return `Checked ${ago(now.value - u.checkedAt.value)}.`;
  return undefined;
});
</script>

<template>
  <MpGroup title="MacPilot app" :footer="footer">
    <div class="flex min-h-[60px] items-center gap-3 px-4 py-2.5" data-testid="app-version">
      <img src="/icon.svg" alt="" class="size-[30px] shrink-0 rounded-[7px]" />
      <div class="min-w-0 flex-1">
        <p class="text-[16px] leading-tight">Version {{ u.current.sha }}</p>
        <p class="mt-0.5 text-[13px] leading-tight text-text-3">Built {{ built }}</p>
      </div>
      <Transition name="mp-fade" mode="out-in">
        <button
          v-if="u.status.value === 'available'"
          key="update"
          type="button"
          class="mp-press min-h-9 shrink-0 rounded-full bg-accent px-4 text-[15px] font-semibold text-white"
          @click="u.updateNow()"
        >
          Update
        </button>
        <span
          v-else-if="u.status.value === 'updating' || u.status.value === 'checking'"
          key="busy"
          class="flex shrink-0 items-center gap-2 text-[15px] text-text-2"
          role="status"
        >
          <span
            class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
            aria-hidden="true"
          />
          {{ u.status.value === 'updating' ? 'Updating…' : 'Checking…' }}
        </span>
        <button
          v-else-if="u.status.value === 'current'"
          key="current"
          type="button"
          class="mp-press -mr-1 flex min-h-11 shrink-0 items-center gap-1.5 px-1 text-[15px] text-success"
          aria-label="Up to date. Check again"
          @click="u.check()"
        >
          <MpIcon name="check" size="size-[18px]" />Up to date
        </button>
        <button
          v-else
          key="retry"
          type="button"
          class="mp-press -mr-1 min-h-11 shrink-0 px-1 text-[15px] font-semibold text-accent"
          @click="u.check()"
        >
          {{ u.status.value === 'error' ? 'Try again' : 'Check' }}
        </button>
      </Transition>
    </div>
  </MpGroup>
</template>
