<script setup lang="ts">
/**
 * Bounded sparkline: one SVG path, 0–100 scale. With `stamp` (the newest sample's time) the line
 * scrolls one step per sample instead of jumping.
 */
const props = defineProps<{ values: number[]; capacity?: number; label: string; stamp?: number }>();
const W = 120;
const H = 32;
const g = ref<SVGGElement | null>(null);
useChartScroll(
  g,
  () => W / ((props.capacity ?? 60) - 1),
  () => props.stamp,
);
const d = computed(() => {
  const cap = props.capacity ?? 60;
  const v = props.values.slice(-cap);
  if (v.length < 2) return '';
  const step = W / (cap - 1);
  const x0 = W - (v.length - 1) * step;
  return v
    .map(
      (y, i) =>
        `${i ? 'L' : 'M'}${(x0 + i * step).toFixed(1)},${(H - (Math.min(100, Math.max(0, y)) / 100) * H).toFixed(1)}`,
    )
    .join(' ');
});
</script>

<template>
  <svg
    :viewBox="`0 0 ${W} ${H}`"
    class="h-8 w-full"
    preserveAspectRatio="none"
    role="img"
    :aria-label="label"
  >
    <g ref="g">
      <path
        :d="d"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
        stroke-linejoin="round"
      />
    </g>
  </svg>
</template>
