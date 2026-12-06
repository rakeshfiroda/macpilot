<script setup lang="ts">
/**
 * Step log: what the app and its service worker did last on this phone, to send when a screen
 * hangs. Open without signing in. No personal data (paths have ids removed).
 * With ?stopped=<path>, the app opened this instead of a screen that froze the page last time.
 */
const route = useRoute();
const stopped = computed(() => {
  const p = route.query.stopped;
  return typeof p === 'string' && p.startsWith('/devices/') ? p : null;
});
</script>

<template>
  <main class="pb-10">
    <AppHeader title="Step log" back="/" />
    <section
      v-if="stopped"
      data-testid="stopped-notice"
      class="mb-5 flex flex-col gap-3 rounded-2xl bg-surface p-4"
    >
      <div class="flex items-start gap-3">
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning"
          aria-hidden="true"
        >
          <MpIcon name="activity" size="size-5" />
        </span>
        <div class="min-w-0">
          <h2 class="text-[17px] font-semibold tracking-tight">
            The Mac screen stopped responding
          </h2>
          <p class="mt-1 text-[15px] leading-snug text-text-2">
            So MacPilot opened the step log instead. Tap <strong>Try again</strong>: the screen then
            adds its cards one at a time and notes each. If it stops again, copy the log and send
            it.
          </p>
        </div>
      </div>
      <div class="flex gap-2">
        <UiButton
          class="flex-1"
          variant="secondary"
          @click="navigateTo({ path: stopped, query: { steps: '1' } })"
        >
          Try again
        </UiButton>
        <UiButton class="flex-1" variant="secondary" @click="navigateTo('/')">My Macs</UiButton>
      </div>
    </section>
    <p v-else class="mb-4 text-[15px] leading-snug text-text-2">
      What MacPilot did last on this phone. Nothing here is sent anywhere: copy it and send it if a
      screen doesn't open.
    </p>
    <MpStepLog clearable />
  </main>
</template>
