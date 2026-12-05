<script setup lang="ts">
/** A big number with a label, an optional note and an optional two-minute sparkline. */
defineProps<{
  label: string;
  value: string;
  unit?: string;
  note?: string;
  values?: number[];
  color?: string;
  sparkLabel?: string;
}>();
</script>

<template>
  <div class="flex flex-col gap-2 rounded-tile bg-surface p-4">
    <div class="flex items-baseline justify-between gap-3">
      <span class="text-[15px] font-semibold">{{ label }}</span>
      <span v-if="note" class="truncate text-[13px] text-text-2">{{ note }}</span>
    </div>
    <p class="text-[34px] leading-none font-bold tracking-[-0.02em] tabular-nums" :class="color">
      {{ value
      }}<span v-if="unit && value !== '–'" class="text-[17px] font-semibold text-text-2">{{
        unit
      }}</span>
    </p>
    <MpSpark v-if="values" :values="values" :label="sparkLabel ?? label" :class="color" />
  </div>
</template>
