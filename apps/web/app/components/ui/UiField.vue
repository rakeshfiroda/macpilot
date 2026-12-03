<script setup lang="ts">
const model = defineModel<string>({ required: true });
defineProps<{
  label: string;
  id: string;
  type?: string;
  inputmode?: 'text' | 'email' | 'numeric';
  autocomplete?: string;
  placeholder?: string;
  mono?: boolean;
  maxlength?: number;
}>();
</script>

<template>
  <label :for="id" class="block">
    <span class="mb-1.5 block text-[13px] font-medium uppercase tracking-wide text-text-3">{{
      label
    }}</span>
    <input
      :id="id"
      v-model="model"
      :type="type ?? 'text'"
      :inputmode="inputmode"
      :autocomplete="autocomplete"
      :placeholder="placeholder"
      :maxlength="maxlength"
      autocapitalize="off"
      spellcheck="false"
      class="min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-[17px] text-text placeholder:text-text-3 focus:border-accent focus:outline-none"
      :class="{ 'font-mono tracking-[0.2em] uppercase': mono }"
    />
  </label>
</template>
