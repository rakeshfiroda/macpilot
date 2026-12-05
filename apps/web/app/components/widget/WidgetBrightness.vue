<script setup lang="ts">
/** Built-in display brightness, one step per press (the Mac's own brightness keys). */
const c = useDevice();
const brightCap = computed(() => c.cap('display.brightness'));
const note = computed(() => {
  if (!c.ready.value) return 'Available when your Mac is connected';
  if (c.state.value.display?.hasBuiltIn === false)
    return 'No built-in display found (lid closed or external display only)';
  if (brightCap.value.reason === 'PERMISSION_REQUIRED')
    return 'Needs Accessibility: allow it from the MacPilot menu on the Mac';
  return brightCap.value.note ?? 'Built-in display, one step at a time';
});
async function bright(direction: 'up' | 'down') {
  await c.act(`bright.${direction}`, 'display.adjustBrightness', { direction });
}
const error = computed(() => c.errors['bright.up'] ?? c.errors['bright.down'] ?? null);
</script>

<template>
  <UiCard>
    <div class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-[17px] font-semibold">Brightness</h2>
        <p class="text-[14px] text-text-2">
          {{ note }}
        </p>
      </div>
      <div class="flex shrink-0 gap-2">
        <button
          v-for="d in ['down', 'up'] as const"
          :key="d"
          class="mp-press flex size-12 items-center justify-center rounded-2xl bg-surface-2 disabled:opacity-40"
          :disabled="!brightCap.enabled || c.pending[`bright.${d}`]"
          :aria-label="d === 'up' ? 'Brighter' : 'Dimmer'"
          @click="bright(d)"
        >
          <MpIcon :name="d === 'up' ? 'sun' : 'sun-dim'" size="size-6" />
        </button>
      </div>
    </div>
    <p v-if="error" class="mt-2 text-[14px] text-danger" role="alert">{{ error }}</p>
  </UiCard>
</template>
