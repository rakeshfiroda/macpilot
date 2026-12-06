<script setup lang="ts">
/** Confirmation for actions with consequences: says exactly what will happen, then asks. */
defineProps<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  icon?: string;
  destructive?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{ confirm: []; close: [] }>();
</script>

<template>
  <MpSheet :open="open" :title="title" hide-header @close="emit('close')">
    <div class="flex flex-col items-center gap-2.5 pt-2 text-center">
      <span
        v-if="icon"
        class="flex size-14 items-center justify-center rounded-full bg-surface-2"
        :class="destructive ? 'text-danger' : 'text-text'"
      >
        <MpIcon :name="icon" size="size-7" />
      </span>
      <h2 class="text-[22px] font-bold tracking-[-0.02em]">{{ title }}</h2>
      <p class="max-w-[19rem] text-[15px] leading-snug text-text-2">{{ message }}</p>
    </div>
    <slot />
    <div class="mt-5 flex flex-col gap-2.5">
      <UiButton
        :variant="destructive ? 'danger' : 'primary'"
        :loading="busy"
        data-autofocus
        @click="emit('confirm')"
        >{{ confirmLabel }}</UiButton
      >
      <UiButton variant="secondary" @click="emit('close')">Cancel</UiButton>
    </div>
  </MpSheet>
</template>
