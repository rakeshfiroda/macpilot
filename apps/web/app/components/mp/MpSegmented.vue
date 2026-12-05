<script setup lang="ts" generic="T extends string">
/** Segmented control (radiogroup). Arrow keys move the selection. */
const props = defineProps<{ options: readonly { value: T; label: string }[]; label: string }>();
const model = defineModel<T>({ required: true });
const refs = ref<HTMLButtonElement[]>([]);
const index = computed(() =>
  Math.max(
    0,
    props.options.findIndex((o) => o.value === model.value),
  ),
);
function onKey(e: KeyboardEvent, i: number) {
  const d =
    e.key === 'ArrowRight' || e.key === 'ArrowDown'
      ? 1
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
        ? -1
        : 0;
  if (!d) return;
  e.preventDefault();
  const n = (i + d + props.options.length) % props.options.length;
  model.value = props.options[n]!.value;
  refs.value[n]?.focus();
}
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="label"
    class="relative flex rounded-[10px] bg-surface-2 p-[3px]"
  >
    <!-- One thumb that slides to the selected option (transform only). -->
    <span
      class="mp-seg-thumb pointer-events-none absolute inset-y-[3px] left-[3px] rounded-lg bg-border shadow-sm"
      :style="{
        width: `calc((100% - 6px) / ${options.length})`,
        transform: `translateX(${index * 100}%)`,
      }"
      aria-hidden="true"
    />
    <button
      v-for="(o, i) in options"
      :key="o.value"
      ref="refs"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      :tabindex="model === o.value ? 0 : -1"
      class="mp-press relative min-h-8 flex-1 rounded-lg px-3 text-[14px] font-semibold whitespace-nowrap transition-colors duration-200"
      :class="model === o.value ? 'text-text' : 'text-text-2'"
      @click="model = o.value"
      @keydown="onKey($event, i)"
    >
      {{ o.label }}
    </button>
  </div>
</template>
