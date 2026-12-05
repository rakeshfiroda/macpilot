<script setup lang="ts">
/**
 * Bottom sheet for confirmations and pickers. Slides from the bottom and dismisses the same
 * way (drawer easing); the backdrop fades. Escape, backdrop tap and Cancel close it.
 */
const props = defineProps<{ open: boolean; title: string; description?: string }>();
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement | null>(null);
let lastFocus: HTMLElement | null = null;

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close');
}
watch(
  () => props.open,
  async (o) => {
    if (o) {
      lastFocus = document.activeElement as HTMLElement | null;
      document.addEventListener('keydown', onKey);
      await nextTick();
      panel.value?.querySelector<HTMLElement>('[data-autofocus], button')?.focus();
    } else {
      document.removeEventListener('keydown', onKey);
      lastFocus?.focus?.();
    }
  },
);
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <Transition name="mp-scrim">
      <div
        v-if="open"
        class="fixed inset-0 z-40 bg-scrim"
        aria-hidden="true"
        @click="emit('close')"
      />
    </Transition>
    <Transition name="mp-sheet">
      <div
        v-if="open"
        ref="panel"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        class="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] max-w-md overflow-y-auto overscroll-contain rounded-t-sheet bg-surface px-5 pt-2 shadow-2xl"
        :style="{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }"
      >
        <div class="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
        <h2 class="text-[20px] font-semibold tracking-tight">{{ title }}</h2>
        <p v-if="description" class="mt-1 text-[15px] leading-snug text-text-2">
          {{ description }}
        </p>
        <div class="mt-4">
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style>
.mp-scrim-enter-active {
  transition: opacity 240ms var(--ease-out);
}
.mp-scrim-leave-active {
  transition: opacity 180ms var(--ease-out);
}
.mp-scrim-enter-from,
.mp-scrim-leave-to {
  opacity: 0;
}
.mp-sheet-enter-active {
  transition: transform 420ms var(--ease-drawer);
}
.mp-sheet-leave-active {
  transition: transform 260ms var(--ease-drawer);
}
.mp-sheet-enter-from,
.mp-sheet-leave-to {
  transform: translateY(100%);
}
@media (prefers-reduced-motion: reduce) {
  .mp-sheet-enter-active,
  .mp-sheet-leave-active {
    transition: opacity 160ms var(--ease-out);
  }
  .mp-sheet-enter-from,
  .mp-sheet-leave-to {
    transform: none;
    opacity: 0;
  }
}
</style>
