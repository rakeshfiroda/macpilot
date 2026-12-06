<script setup lang="ts">
/**
 * Error boundary: if anything inside fails while rendering, show a small card with the error
 * instead of breaking the whole screen. `resetKey` changing (for example the route) tries again.
 */
const props = defineProps<{ label: string; resetKey?: unknown }>();
const error = ref<string | null>(null);
crumb(`render ${props.label}`);
onMounted(() => crumb(`shown ${props.label}`));
onErrorCaptured((e) => {
  error.value = describeError(e);
  crumb(`boundary ${props.label}: ${error.value}${stackFrame(e)}`);
  console.error(`[${props.label}]`, e);
  return false;
});
watch(
  () => props.resetKey,
  () => (error.value = null),
);
</script>

<template>
  <div
    v-if="error"
    class="flex flex-col gap-1 rounded-tile bg-surface p-4"
    role="alert"
    :data-boundary="label"
  >
    <p class="text-[15px] font-semibold">{{ label }} couldn't be shown</p>
    <p class="font-mono text-[12px] break-words text-text-2 select-text">{{ error }}</p>
    <button
      type="button"
      class="mp-press mt-1 -ml-1 min-h-11 self-start px-1 text-[15px] font-semibold text-accent"
      @click="error = null"
    >
      Try again
    </button>
  </div>
  <slot v-else />
</template>
