<script setup lang="ts">
import { DEVICE_KEY } from '~/composables/useDeviceControl';

const route = useRoute();
const deviceId = String(route.params.id);
const store = useControllerStore();
const c = useDeviceControl(deviceId);
provide(DEVICE_KEY, c);

const deviceName = computed(
  () => c.state.value.device?.name ?? store.devices.find((d) => d.id === deviceId)?.name ?? 'Mac',
);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)));
onBeforeUnmount(() => tick && clearInterval(tick));
const staleNote = computed(() => {
  if (c.ready.value || !c.updatedAt.value) return null;
  return `Showing last known values from ${ago(now.value - c.updatedAt.value)}.`;
});

const tabs = [
  { to: '', label: 'Control', icon: 'sliders' },
  { to: '/media', label: 'Media', icon: 'music' },
  { to: '/apps', label: 'Apps', icon: 'grid' },
  { to: '/monitor', label: 'Monitor', icon: 'activity' },
  { to: '/settings', label: 'Settings', icon: 'gear' },
];
const base = `/devices/${deviceId}`;
function isActive(to: string) {
  // Command history lives under Settings.
  if (to === '/settings' && route.path.startsWith(`${base}/activity`)) return true;
  return to === ''
    ? route.path === base || route.path === `${base}/`
    : route.path.startsWith(base + to);
}
</script>

<template>
  <main class="pb-24">
    <AppHeader :title="deviceName" back="/" />
    <div class="-mt-2 mb-4 flex flex-wrap items-center gap-2">
      <StatusPill :connection="c.connection.value" :device-online="c.deviceOnline.value" />
      <span
        v-if="c.paused.value"
        class="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1 text-[13px] font-medium text-warning"
      >
        <MpIcon name="pause" size="size-3" /> Paused on Mac
      </span>
    </div>
    <p
      v-if="c.connection.value !== 'connected' && c.connectionReason.value"
      class="-mt-2 mb-4 text-[13px] text-text-3"
    >
      {{ c.connectionReason.value }}
    </p>

    <div v-if="c.setupError.value === 'not-paired'" class="flex flex-col gap-4">
      <UiNotice tone="warning">This phone is not paired with this Mac yet.</UiNotice>
      <UiButton @click="navigateTo('/pair')">Pair this phone</UiButton>
    </div>
    <UiNotice v-else-if="c.setupError.value" tone="danger">{{ c.setupError.value }}</UiNotice>

    <template v-else>
      <div class="mb-4 flex flex-col gap-3 empty:hidden">
        <UiNotice v-if="c.tokenError.value" tone="danger">{{ c.tokenError.value }}</UiNotice>
        <UiNotice
          v-else-if="c.connection.value === 'connected' && c.deviceOnline.value === false"
          tone="info"
        >
          Your Mac is not reachable. It may be asleep, shut down, offline, or MacPilot is not
          running.
        </UiNotice>
        <UiNotice v-if="c.paused.value && c.ready.value" tone="warning">
          Remote access is paused on the Mac. Turn it back on from the MacPilot menu on the Mac.
        </UiNotice>
        <p v-if="staleNote" class="text-[13px] text-text-3">{{ staleNote }}</p>
      </div>
      <NuxtPage :transition="{ name: 'mp-fade', mode: 'out-in' }" />
    </template>

    <nav
      v-if="!c.setupError.value"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-border/60 bg-bg/85 backdrop-blur-xl"
      :style="{ paddingBottom: 'env(safe-area-inset-bottom)' }"
      aria-label="Mac sections"
    >
      <ul class="mx-auto flex max-w-md">
        <li v-for="t in tabs" :key="t.label" class="flex-1">
          <NuxtLink
            :to="base + t.to"
            replace
            class="mp-press flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium"
            :class="isActive(t.to) ? 'text-accent' : 'text-text-3'"
            :aria-current="isActive(t.to) ? 'page' : undefined"
          >
            <MpIcon :name="t.icon" size="size-6" />
            {{ t.label }}
          </NuxtLink>
        </li>
      </ul>
    </nav>
  </main>
</template>
