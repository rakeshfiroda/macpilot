<script setup lang="ts">
/** Inset grouped list section (iOS Settings style): optional header and footer. */
defineProps<{ title?: string; footer?: string }>();
</script>

<template>
  <section>
    <h2
      v-if="title"
      class="mb-1.5 px-4 text-[13px] font-semibold tracking-wide text-text-3 uppercase"
    >
      {{ title }}
    </h2>
    <div class="divide-y divide-border/60 overflow-hidden rounded-tile bg-surface">
      <slot />
    </div>
    <p v-if="footer" class="mt-1.5 px-4 text-[13px] leading-snug text-text-3">{{ footer }}</p>
  </section>
</template>
