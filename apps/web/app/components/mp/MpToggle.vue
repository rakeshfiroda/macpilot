<script setup lang="ts">
/** Visual switch (the parent element carries role="switch" and handles the press). */
defineProps<{ on: boolean }>();
</script>

<template>
  <span
    class="relative inline-flex h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200"
    :class="on ? 'bg-success' : 'bg-border'"
    aria-hidden="true"
  >
    <span
      class="absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-md transition-transform duration-200 ease-out"
      :style="{ transform: on ? 'translateX(20px)' : 'none' }"
    />
  </span>
</template>
