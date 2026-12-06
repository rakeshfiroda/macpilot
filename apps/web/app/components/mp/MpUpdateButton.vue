<script setup lang="ts">
/**
 * Always-there Update button (My Macs header): loads the newest MacPilot whether or not the
 * check ran. A dot marks that a newer version is live.
 */
const u = useAppUpdate();
const available = computed(() => u.status.value === 'available');
const busy = computed(() => u.status.value === 'updating');
</script>

<template>
  <button
    type="button"
    class="mp-press relative flex min-h-11 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold"
    :class="available ? 'bg-accent text-on-accent' : 'bg-surface text-accent'"
    :disabled="busy"
    :aria-label="available ? 'Update MacPilot, a new version is ready' : 'Update MacPilot'"
    data-testid="update-button"
    @click="u.updateNow()"
  >
    <span
      v-if="busy"
      class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
      aria-hidden="true"
    />
    <MpIcon v-else name="refresh" size="size-[17px]" />
    {{ busy ? 'Updating…' : 'Update' }}
    <span
      v-if="available && !busy"
      class="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-danger ring-2 ring-bg"
      data-testid="update-dot"
      aria-hidden="true"
    />
  </button>
</template>
