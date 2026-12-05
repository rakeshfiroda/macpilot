<script setup lang="ts">
/** App-wide notices: no network, and a new version ready to load. */
const pwa = usePwa();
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
        v-if="pwa.updateReady.value"
        class="pointer-events-auto flex items-center gap-3 rounded-full bg-surface-2/95 py-1.5 pr-1.5 pl-4 text-[14px] shadow-lg backdrop-blur-xl"
        role="status"
      >
        <span>A new version of MacPilot is ready.</span>
        <button
          class="mp-press min-h-9 rounded-full bg-accent px-4 font-semibold text-on-accent"
          @click="pwa.applyUpdate()"
        >
          Reload
        </button>
      </div>
    </Transition>
  </div>
</template>
