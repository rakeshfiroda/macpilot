<script setup lang="ts">
/** One row of an MpGroup: label on the left, value or control on the right. */
defineProps<{ label: string; value?: string | null; tone?: 'success' | 'warning' | 'danger' }>();
</script>

<template>
  <div class="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5 text-[16px]">
    <span class="shrink-0">{{ label }}</span>
    <slot>
      <span
        class="min-w-0 truncate text-right"
        :class="
          tone === 'success'
            ? 'text-success'
            : tone === 'warning'
              ? 'text-warning'
              : tone === 'danger'
                ? 'text-danger'
                : 'text-text-2'
        "
        >{{ value ?? '–' }}</span
      >
    </slot>
  </div>
</template>
