<script setup lang="ts">
/**
 * Control Centre tile. `on` is the Mac's confirmed state; `pending` shows a spinner while a
 * command is in flight (never a fake "on"). `note` explains why a tile is unavailable.
 */
withDefaults(
  defineProps<{
    title: string;
    subtitle?: string | null;
    on?: boolean;
    pending?: boolean;
    disabled?: boolean;
    note?: string | null;
    tone?: 'default' | 'danger';
    label?: string;
  }>(),
  { on: false, pending: false, disabled: false, tone: 'default' },
);
defineEmits<{ press: [] }>();
</script>

<template>
  <button
    type="button"
    class="mp-press relative flex min-h-[5.5rem] w-full flex-col items-start justify-between gap-2 rounded-tile p-3.5 text-left disabled:cursor-not-allowed"
    :class="[on ? 'bg-text text-bg' : 'bg-surface text-text', disabled ? 'opacity-45' : '']"
    :disabled="disabled || pending"
    :aria-pressed="on"
    :aria-busy="pending || undefined"
    :aria-label="label"
    @click="$emit('press')"
  >
    <span
      class="flex size-9 items-center justify-center rounded-full"
      :class="on ? 'bg-bg/10' : tone === 'danger' ? 'bg-danger/15 text-danger' : 'bg-surface-2'"
      aria-hidden="true"
    >
      <span
        v-if="pending"
        class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      <slot v-else name="icon" />
    </span>
    <span class="min-w-0 w-full">
      <span class="block truncate text-[15px] font-semibold leading-tight">{{ title }}</span>
      <span
        v-if="note || subtitle"
        class="block truncate text-[13px] leading-tight"
        :class="on ? 'opacity-70' : 'text-text-2'"
        >{{ note ?? subtitle }}</span
      >
    </span>
  </button>
</template>
