<script setup lang="ts">
/** Output or input audio: slider, mute, and device picker. Values shown are the Mac's. */
const props = defineProps<{ scope: 'output' | 'input' }>();
const c = useDevice();
const isOut = props.scope === 'output';
const vol = isOut ? c.outputVolume : c.inputVolume;
const audio = computed(() => c.state.value.audio?.[props.scope]);
const muteKey = `${props.scope}.mute`;
// The requested value shows at once while the Mac confirms (see actIntent).
const muted = computed(
  () => (c.intents[muteKey] as boolean | undefined) ?? audio.value?.muted ?? null,
);
const volumeCap = computed(() => c.cap(`audio.${props.scope}.volume`));
const muteCap = computed(() => c.cap(`audio.${props.scope}.mute`));
const selectCap = computed(() => c.cap(`audio.${props.scope}.select`));
const devices = computed(() => audio.value?.devices ?? []);
const picking = ref(false);

const selectKey = `${props.scope}.select`;

async function toggleMute() {
  if (muted.value === null || c.pending[muteKey]) return;
  const want = !muted.value;
  const type = isOut
    ? want
      ? 'audio.output.mute'
      : 'audio.output.unmute'
    : want
      ? 'audio.input.mute'
      : 'audio.input.unmute';
  await c.actIntent(muteKey, want, type, {});
}

const iconName = computed(() => {
  if (!isOut) return muted.value ? 'mic-off' : 'mic';
  if (muted.value) return 'speaker-off';
  const v = vol.value.value ?? 0;
  return v === 0 ? 'speaker-zero' : v < 34 ? 'speaker-low' : 'speaker';
});
const title = isOut ? 'Sound' : 'Microphone';
const error = computed(() => vol.error.value ?? c.errors[muteKey] ?? c.errors[selectKey] ?? null);
const unavailable = computed(() => {
  if (!c.ready.value) return isOut ? 'Controls turn on when your Mac is connected.' : null;
  if (!volumeCap.value.enabled && volumeCap.value.note) return volumeCap.value.note;
  return null;
});
</script>

<template>
  <UiCard>
    <div class="mb-3 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-[17px] font-semibold">{{ title }}</h2>
        <button
          v-if="audio?.deviceName"
          class="mp-press -ml-1 flex max-w-full items-center gap-0.5 rounded-lg px-1 text-[14px] text-text-2 disabled:opacity-60"
          :disabled="!selectCap.enabled || devices.length < 2"
          :aria-label="`${title} device: ${audio.deviceName}. Change`"
          @click="picking = true"
        >
          <span class="truncate">{{ audio.deviceName }}</span>
          <MpIcon
            v-if="selectCap.enabled && devices.length > 1"
            name="chevron"
            size="size-3.5 rotate-90"
          />
        </button>
        <p v-else class="text-[14px] text-text-3">{{ c.ready.value ? 'No device' : '–' }}</p>
      </div>
      <span
        class="shrink-0 text-[15px] tabular-nums text-text-2"
        :data-testid="isOut ? 'volume-label' : 'mic-label'"
        >{{ vol.value.value === null ? '–' : muted ? 'Muted' : `${vol.value.value}%` }}</span
      >
    </div>
    <div class="flex items-center gap-3">
      <button
        class="mp-press relative flex size-14 shrink-0 items-center justify-center rounded-2xl transition-colors disabled:opacity-40"
        :class="muted ? 'bg-text text-bg' : 'bg-surface-2 text-text'"
        :disabled="!muteCap.enabled || muted === null"
        :aria-busy="c.pending[muteKey] || undefined"
        :aria-pressed="muted ?? undefined"
        :aria-label="
          isOut
            ? muted
              ? 'Unmute Mac'
              : 'Mute Mac'
            : muted
              ? 'Unmute microphone'
              : 'Mute microphone'
        "
        @click="toggleMute"
      >
        <span
          v-if="c.pending[muteKey]"
          class="mp-ring mp-ring-still rounded-[1.1rem]"
          aria-hidden="true"
        />
        <span class="grid place-items-center *:col-start-1 *:row-start-1">
          <Transition name="mp-icon">
            <MpIcon :key="iconName" :name="iconName" size="size-6" />
          </Transition>
        </span>
      </button>
      <MpSlider
        :value="vol.value.value"
        :label="isOut ? 'Mac output volume' : 'Mac microphone level'"
        :disabled="!volumeCap.enabled || vol.value.value === null"
        :dimmed="muted === true"
        :data-testid="isOut ? 'volume-slider' : 'mic-slider'"
        @input="vol.drag"
        @commit="vol.commit"
      />
    </div>
    <Transition name="mp-fade">
      <p v-if="error" class="mt-3 text-[14px] text-danger" role="alert">{{ error }}</p>
      <p v-else-if="unavailable" class="mt-3 text-[14px] text-text-3">{{ unavailable }}</p>
    </Transition>

    <MpOutputPicker :open="picking" :scope="scope" @close="picking = false" />
  </UiCard>
</template>
