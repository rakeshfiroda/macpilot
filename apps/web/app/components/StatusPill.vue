<script setup lang="ts">
const props = defineProps<{ connection: string; deviceOnline: boolean | null }>();
const view = computed(() => {
  if (props.connection === 'failed') return { label: 'Cannot connect', tone: 'bg-danger' };
  if (props.connection !== 'connected')
    return {
      label: props.connection === 'offline' ? 'No connection' : 'Connecting…',
      tone: 'bg-warning',
    };
  if (props.deviceOnline === false) return { label: 'Mac offline', tone: 'bg-text-3' };
  if (props.deviceOnline === null) return { label: 'Checking Mac…', tone: 'bg-warning' };
  return { label: 'Connected', tone: 'bg-success' };
});
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-[13px] font-medium text-text-2"
    role="status"
    aria-live="polite"
  >
    <span class="size-2 rounded-full" :class="view.tone" aria-hidden="true" />
    {{ view.label }}
  </span>
</template>
