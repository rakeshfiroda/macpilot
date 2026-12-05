<script setup lang="ts">
/**
 * Visual switch (the parent element carries role="switch" and handles the press). iOS feel:
 * the knob stretches toward its travel while pressed and slides on a spring.
 */
defineProps<{ on: boolean }>();
</script>

<template>
  <span class="mp-toggle" :class="on ? 'is-on' : ''" aria-hidden="true">
    <span class="mp-knob" />
  </span>
</template>
