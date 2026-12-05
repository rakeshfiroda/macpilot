<script setup lang="ts">
/** Sheet listing the Mac's audio devices; choosing one makes it the Mac's default. */
const props = defineProps<{ open: boolean; scope: 'output' | 'input' }>();
const emit = defineEmits<{ close: [] }>();
const c = useDevice();
const isOut = props.scope === 'output';
const audio = computed(() => c.state.value.audio?.[props.scope]);
const devices = computed(() => audio.value?.devices ?? []);
const selectKey = `${props.scope}.select`;
const choosing = ref<string | null>(null);

async function choose(id: string) {
  if (id === audio.value?.deviceId) return emit('close');
  choosing.value = id;
  const o = await c.act(
    selectKey,
    isOut ? 'audio.output.selectDevice' : 'audio.input.selectDevice',
    { deviceId: id },
  );
  choosing.value = null;
  if (o.status === 'succeeded') emit('close');
}
</script>

<template>
  <MpSheet
    :open="open"
    :title="isOut ? 'Sound output' : 'Microphone'"
    description="Changes the Mac's default device."
    @close="emit('close')"
  >
    <ul class="-mx-1 flex max-h-[50dvh] flex-col gap-1 overflow-y-auto">
      <li v-for="d in devices" :key="d.id">
        <button
          class="mp-press flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] active:bg-surface-2"
          :disabled="choosing !== null"
          @click="choose(d.id)"
        >
          <span class="flex-1 truncate">{{ d.name }}</span>
          <span
            v-if="choosing === d.id"
            class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
            aria-label="Switching"
          />
          <MpIcon v-else-if="d.id === audio?.deviceId" name="check" size="size-5 text-accent" />
        </button>
      </li>
    </ul>
    <p v-if="c.errors[selectKey]" class="mt-2 text-[14px] text-danger" role="alert">
      {{ c.errors[selectKey] }}
    </p>
    <UiButton variant="secondary" class="mt-3" @click="emit('close')">Done</UiButton>
  </MpSheet>
</template>
