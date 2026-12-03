<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'info' | 'warning' | 'danger' | 'success' }>(), { tone: 'info' });
</script>

<template>
  <div
    role="status"
    class="rounded-2xl px-4 py-3 text-[15px] leading-snug"
    :class="{
      'bg-surface-2 text-text-2': tone === 'info',
      'bg-warning/15 text-warning': tone === 'warning',
      'bg-danger/15 text-danger': tone === 'danger',
      'bg-success/15 text-success': tone === 'success',
    }"
  >
    <slot />
  </div>
</template>
