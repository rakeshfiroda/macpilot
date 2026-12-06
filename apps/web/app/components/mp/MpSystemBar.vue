<script setup lang="ts">
/** App-wide notices: no network, and a new version ready to load. */
const pwa = usePwa();
const app = useAppUpdate();
// A newer build is live (asked from the server), or the worker has one ready.
const showUpdate = computed(
  () =>
    app.status.value === 'available' || app.status.value === 'updating' || pwa.updateReady.value,
);
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 top-0 z-40 flex flex-col items-center gap-2 px-4"
    :style="{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)' }"
  >
    <Transition name="mp-drop">
      <p
        v-if="!pwa.online.value"
        class="pointer-events-auto flex items-center gap-2 rounded-full bg-surface-2/95 px-4 py-2 text-[14px] font-medium shadow-lg backdrop-blur-xl"
        role="status"
      >
        <span class="size-2 rounded-full bg-warning" aria-hidden="true" />
        No internet connection. Showing last known values.
      </p>
    </Transition>
    <Transition name="mp-drop">
      <div
        v-if="showUpdate"
        class="pointer-events-auto flex items-center gap-3 rounded-full bg-surface-2/95 py-1.5 pr-1.5 pl-4 text-[14px] shadow-lg backdrop-blur-xl"
        role="status"
      >
        <span>A new version of MacPilot is ready.</span>
        <button
          class="mp-press flex min-h-9 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-on-accent"
          :disabled="app.status.value === 'updating'"
          @click="app.status.value === 'available' ? app.updateNow() : pwa.applyUpdate()"
        >
          <span
            v-if="app.status.value === 'updating'"
            class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
            aria-hidden="true"
          />
          {{ app.status.value === 'updating' ? 'Updating…' : 'Update' }}
        </button>
      </div>
    </Transition>
  </div>
</template>
