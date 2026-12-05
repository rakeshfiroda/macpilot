<script setup lang="ts">
/** "This screen didn't load": the error line to send, Reload (fresh files) and My Macs. */
defineProps<{ title: string; detail: string; busy?: boolean }>();
const emit = defineEmits<{ reload: []; home: [] }>();
</script>

<template>
  <div class="flex w-full max-w-sm flex-col items-center gap-3 text-center">
    <span
      class="flex size-14 items-center justify-center rounded-full bg-warning/15 text-warning"
      aria-hidden="true"
    >
      <MpIcon name="refresh" size="size-7" />
    </span>
    <h2 id="load-error-title" class="text-[22px] font-semibold tracking-tight">{{ title }}</h2>
    <p class="text-[15px] leading-snug text-text-2">
      Reload gets a fresh copy of MacPilot. If this keeps happening, send the line below.
    </p>
    <p
      id="load-error-detail"
      class="w-full rounded-xl bg-surface px-3 py-2 text-left font-mono text-[12px] break-words text-text-2 select-text"
    >
      {{ detail }}
    </p>
    <UiButton class="mt-2 w-full" :loading="busy" @click="emit('reload')">Reload</UiButton>
    <UiButton class="w-full" variant="ghost" @click="emit('home')">Back to My Macs</UiButton>
  </div>
</template>
