<script setup lang="ts">
/** Home Screen install guidance: a real prompt where the browser offers one, steps on iPhone. */
const pwa = usePwa();
const show = computed(
  () =>
    !pwa.standalone.value &&
    !pwa.installDismissed.value &&
    (pwa.canPrompt.value || pwa.iosInstallable.value),
);
</script>

<template>
  <Transition name="mp-fade">
    <UiCard v-if="show" class="relative">
      <button
        class="mp-press absolute top-2 right-2 flex size-11 items-center justify-center rounded-full text-text-3"
        aria-label="Hide install tip"
        @click="pwa.dismissInstall()"
      >
        <MpIcon name="x" />
      </button>
      <div class="flex items-start gap-3 pr-8">
        <img src="/apple-touch-icon.png" alt="" class="size-12 shrink-0 rounded-[11px]" />
        <div class="min-w-0">
          <h2 class="text-[17px] font-semibold">Add MacPilot to your Home Screen</h2>
          <p class="mt-0.5 text-[14px] leading-snug text-text-2">
            Opens full screen like an app, and loads even without a connection.
          </p>
        </div>
      </div>
      <UiButton v-if="pwa.canPrompt.value" class="mt-4" @click="pwa.install()">
        Install MacPilot
      </UiButton>
      <ol v-else class="mt-4 flex flex-col gap-2 text-[15px]">
        <li class="flex items-center gap-3">
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent"
            ><MpIcon name="share" size="size-4"
          /></span>
          Tap Share in Safari’s toolbar
        </li>
        <li class="flex items-center gap-3">
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-accent"
            ><MpIcon name="plus-square" size="size-4"
          /></span>
          Choose Add to Home Screen, then Add
        </li>
      </ol>
    </UiCard>
  </Transition>
</template>
