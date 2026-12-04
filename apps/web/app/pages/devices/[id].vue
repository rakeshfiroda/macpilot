<script setup lang="ts">
const route = useRoute();
const deviceId = String(route.params.id);
const store = useControllerStore();
const c = useDeviceControl(deviceId);

const deviceName = computed(
  () => c.state.value.device?.name ?? store.devices.find((d) => d.id === deviceId)?.name ?? 'Mac',
);
const canControl = computed(() => c.ready.value && c.volume.value !== null);
const sliderValue = computed(() => c.volume.value ?? 0);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)));
onBeforeUnmount(() => tick && clearInterval(tick));
const staleNote = computed(() => {
  if (c.ready.value || !c.updatedAt.value) return null;
  const s = Math.round((now.value - c.updatedAt.value) / 1000);
  return `Showing last known values from ${s < 60 ? `${s} s` : `${Math.round(s / 60)} min`} ago.`;
});

function onInput(e: Event) {
  c.dragVolume(Number((e.target as HTMLInputElement).value));
}
function onChange(e: Event) {
  c.commitVolume(Number((e.target as HTMLInputElement).value));
}

const statusText: Record<string, string> = {
  sending: 'Sending…',
  accepted: 'Running…',
  succeeded: 'Done',
  failed: 'Failed',
  rejected: 'Rejected by Mac',
  expired: 'Expired',
  unsupported: 'Not supported',
  permission_denied: 'Permission needed',
  cancelled: 'Cancelled',
  timed_out: 'No response',
  result_unknown: 'Result unknown',
  send_failed: 'Not sent',
};
const labels: Record<string, string> = {
  'audio.output.setVolume': 'Set volume',
  'audio.output.mute': 'Mute',
  'audio.output.unmute': 'Unmute',
  'state.requestSnapshot': 'Sync',
  'system.getInfo': 'Get info',
};
const recent = computed(() =>
  c.commands.value.filter((x) => x.type !== 'state.requestSnapshot').slice(0, 5),
);
</script>

<template>
  <main>
    <AppHeader :title="deviceName" back="/" />
    <div class="-mt-2 mb-4">
      <StatusPill :connection="c.connection.value" :device-online="c.deviceOnline.value" />
      <p
        v-if="c.connection.value !== 'connected' && c.connectionReason.value"
        class="mt-2 text-[13px] text-text-3"
      >
        {{ c.connectionReason.value }}
      </p>
    </div>

    <div v-if="c.setupError.value === 'not-paired'" class="flex flex-col gap-4">
      <UiNotice tone="warning">This phone is not paired with this Mac yet.</UiNotice>
      <UiButton @click="navigateTo('/pair')">Pair this phone</UiButton>
    </div>
    <UiNotice v-else-if="c.setupError.value" tone="danger">{{ c.setupError.value }}</UiNotice>

    <div v-else class="flex flex-col gap-4">
      <UiNotice v-if="c.tokenError.value" tone="danger">{{ c.tokenError.value }}</UiNotice>
      <UiNotice
        v-else-if="c.connection.value === 'connected' && c.deviceOnline.value === false"
        tone="info"
      >
        Your Mac is not reachable. It may be asleep, shut down, offline, or MacPilot is not running.
      </UiNotice>
      <p v-if="staleNote" class="text-[13px] text-text-3">{{ staleNote }}</p>

      <UiCard>
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-[17px] font-semibold">Sound</h2>
          <span class="text-[15px] tabular-nums text-text-2" data-testid="volume-label">{{
            c.volume.value === null ? '–' : `${c.volume.value}%`
          }}</span>
        </div>
        <div class="flex items-center gap-3">
          <button
            class="flex size-[3.25rem] shrink-0 items-center justify-center rounded-2xl transition-colors disabled:opacity-40"
            :class="c.muted.value ? 'bg-text text-bg' : 'bg-surface-2 text-text'"
            :disabled="!c.ready.value || c.muted.value === null"
            :aria-pressed="c.muted.value ?? undefined"
            :aria-label="c.muted.value ? 'Unmute Mac' : 'Mute Mac'"
            @click="c.toggleMute"
          >
            <svg
              v-if="c.muted.value"
              viewBox="0 0 24 24"
              class="size-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              <path d="m23 9-6 6M17 9l6 6" />
            </svg>
            <svg
              v-else
              viewBox="0 0 24 24"
              class="size-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
            </svg>
          </button>
          <input
            class="mp-range"
            type="range"
            min="0"
            max="100"
            step="1"
            :value="sliderValue"
            :style="{ '--fill': `${sliderValue}%` }"
            :disabled="!canControl"
            aria-label="Mac output volume"
            data-testid="volume-slider"
            @input="onInput"
            @change="onChange"
          />
        </div>
        <p v-if="c.lastVolumeError.value" class="mt-3 text-[14px] text-danger">
          {{ c.lastVolumeError.value }}
        </p>
        <p v-else-if="!canControl" class="mt-3 text-[14px] text-text-3">
          Controls turn on when your Mac is connected.
        </p>
      </UiCard>

      <UiCard v-if="recent.length">
        <h2 class="mb-2 text-[17px] font-semibold">Recent</h2>
        <ul class="divide-y divide-border">
          <li
            v-for="cmd in recent"
            :key="cmd.commandId"
            class="flex items-center justify-between py-2.5 text-[15px]"
          >
            <span>{{ labels[cmd.type] ?? cmd.type }}</span>
            <span
              :class="
                cmd.status === 'succeeded'
                  ? 'text-success'
                  : ['sending', 'accepted'].includes(cmd.status)
                    ? 'text-text-2'
                    : 'text-danger'
              "
            >
              {{ statusText[cmd.status] ?? cmd.status }}
            </span>
          </li>
        </ul>
      </UiCard>
    </div>
  </main>
</template>
