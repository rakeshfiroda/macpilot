<script setup lang="ts">
/**
 * One row of an MpGroup: optional coloured icon square, label, then a value or a control.
 * With `to` the whole row is a link with a chevron.
 */
const props = defineProps<{
  label: string;
  value?: string | null;
  tone?: 'success' | 'warning' | 'danger';
  icon?: string;
  iconBg?: string;
  to?: string;
}>();
const NuxtLink = resolveComponent('NuxtLink');
const toneClass = computed(() =>
  props.tone === 'success'
    ? 'text-success'
    : props.tone === 'warning'
      ? 'text-warning'
      : props.tone === 'danger'
        ? 'text-danger'
        : 'text-text-2',
);
</script>

<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to"
    class="flex min-h-12 items-center gap-3 px-4 py-2.5 text-[16px]"
    :class="to ? 'mp-press-row' : ''"
  >
    <span
      v-if="icon"
      class="flex size-[30px] shrink-0 items-center justify-center rounded-lg text-white"
      :style="{ background: iconBg ?? 'var(--color-border)' }"
      aria-hidden="true"
    >
      <MpIcon :name="icon" size="size-[18px]" />
    </span>
    <span class="shrink-0">{{ label }}</span>
    <span class="flex min-w-0 flex-1 items-center justify-end gap-1.5">
      <slot>
        <span
          v-if="!to || value !== undefined"
          class="min-w-0 truncate text-right"
          :class="toneClass"
          >{{ value ?? '–' }}</span
        >
      </slot>
      <MpIcon v-if="to" name="chevron" size="size-4 shrink-0 text-text-3" />
    </span>
  </component>
</template>
