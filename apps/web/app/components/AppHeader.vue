<script setup lang="ts">
defineProps<{ title: string; back?: string; subtitle?: string }>();
</script>

<template>
  <header class="flex items-center gap-2 pb-4 pt-3">
    <NuxtLink
      v-if="back"
      :to="back"
      class="-ml-2 flex size-11 items-center justify-center rounded-full text-accent"
      aria-label="Back"
    >
      <svg
        viewBox="0 0 24 24"
        class="size-6"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
    </NuxtLink>
    <div class="min-w-0 flex-1">
      <h1 class="truncate text-[28px] font-bold leading-tight tracking-tight">{{ title }}</h1>
      <p v-if="subtitle" class="truncate text-[15px] text-text-2">{{ subtitle }}</p>
    </div>
    <slot name="right" />
  </header>
</template>
