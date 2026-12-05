<script setup lang="ts">
/**
 * A number that glides to new values (critically damped spring, tabular figures so the width
 * never jumps). `null` shows a dash. Screen readers get the final value, not the frames.
 */
const props = withDefaults(defineProps<{ value: number | null; decimals?: number }>(), {
  decimals: 0,
});
const shown = ref(props.value ?? 0);
const spring = createSpring(props.value ?? 0, {
  response: 0.5,
  damping: 1,
  onUpdate: (v) => (shown.value = v),
});
watch(
  () => props.value,
  (v, old) => {
    if (v === null) return;
    if (old === null || old === undefined) spring.jump(v);
    else spring.to(v);
  },
);
onBeforeUnmount(() => spring.stop());
const text = computed(() => shown.value.toFixed(props.decimals));
const final = computed(() => (props.value === null ? '–' : props.value.toFixed(props.decimals)));
</script>

<template>
  <span class="tabular-nums"
    ><span aria-hidden="true">{{ value === null ? '–' : text }}</span
    ><span class="sr-only">{{ final }}</span></span
  >
</template>
