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
    class="mp-press relative flex min-h-[84px] w-full flex-col items-start justify-between gap-2 rounded-[18px] px-3.5 py-3 text-left transition-[background-color,color,opacity] duration-[220ms] disabled:cursor-not-allowed"
    :class="[
      on
        ? 'bg-accent text-on-accent'
        : tone === 'danger'
          ? 'bg-surface text-danger'
          : 'bg-surface text-text',
      disabled ? 'opacity-45' : '',
    ]"
    :disabled="disabled || pending"
    :aria-pressed="on"
    :aria-busy="pending || undefined"
    :aria-label="label"
    @click="$emit('press')"
  >
    <span class="grid size-6 place-items-center *:col-start-1 *:row-start-1" aria-hidden="true">
      <slot name="icon" />
    </span>
    <span class="flex w-full min-w-0 flex-col">
      <span class="truncate text-[15px] leading-tight font-semibold">{{ title }}</span>
      <span
        v-if="pending || note || subtitle"
        class="grid text-[12px] leading-snug *:col-start-1 *:row-start-1 *:truncate"
        :class="on ? 'opacity-80' : 'text-text-2'"
      >
        <Transition name="mp-fade">
          <span :key="pending ? 'p' : (note ?? subtitle ?? '')">{{
            pending ? 'Sending…' : (note ?? subtitle)
          }}</span>
        </Transition>
      </span>
    </span>
  </button>
</template>
