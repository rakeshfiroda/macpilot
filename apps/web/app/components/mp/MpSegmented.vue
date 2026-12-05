<script setup lang="ts" generic="T extends string">
/** Segmented control (radiogroup). Arrow keys move the selection. */
const props = defineProps<{ options: readonly { value: T; label: string }[]; label: string }>();
const model = defineModel<T>({ required: true });
const refs = ref<HTMLButtonElement[]>([]);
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
  <div role="radiogroup" :aria-label="label" class="flex gap-1 rounded-[10px] bg-surface-2 p-[3px]">
    <button
      v-for="(o, i) in options"
      :key="o.value"
      ref="refs"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      :tabindex="model === o.value ? 0 : -1"
      class="min-h-8 flex-1 rounded-lg px-3 text-[14px] whitespace-nowrap transition-[background-color,color] duration-150"
      :class="model === o.value ? 'bg-border font-semibold text-text shadow-sm' : 'text-text-2'"
      @click="model = o.value"
      @keydown="onKey($event, i)"
    >
      {{ o.label }}
    </button>
  </div>
</template>
