<script setup lang="ts">
/** iOS-style large title with an optional status line and a trailing action slot. */
defineProps<{ title: string; subtitle?: string | null; tone?: 'success' | 'warning' | 'muted' }>();
</script>

<template>
  <header class="flex items-end justify-between gap-3 px-1 pb-1">
    <div class="min-w-0">
      <h1 class="line-clamp-2 text-[30px] break-words leading-tight font-bold tracking-[-0.02em]">
        {{ title }}
      </h1>
      <p
        v-if="subtitle"
        class="mt-0.5 flex min-w-0 items-center gap-1.5 text-[14px] text-text-2"
        role="status"
        aria-live="polite"
      >
        <span
          v-if="tone"
          class="size-[7px] rounded-full"
          :class="
            tone === 'success' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-text-3'
          "
          aria-hidden="true"
        />
        <span class="min-w-0 truncate">{{ subtitle }}</span>
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-2"><slot /></div>
  </header>
</template>
