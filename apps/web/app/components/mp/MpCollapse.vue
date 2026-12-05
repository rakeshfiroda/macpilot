<script setup lang="ts">
/**
 * Shows or hides content by animating its height (grid rows 0fr <-> 1fr) with a fade, so what
 * is below slides instead of jumping. `gap` adds the spacing below inside the animated area.
 */
withDefaults(defineProps<{ show: boolean; gap?: string }>(), { gap: 'pb-3' });
</script>

<template>
  <Transition name="mp-collapse">
    <div v-if="show" class="grid">
      <div class="min-h-0">
        <div :class="gap"><slot /></div>
      </div>
    </div>
  </Transition>
</template>
