<script setup lang="ts">
import { DEVICE_KEY, STEPS_KEY } from '~/composables/useDeviceControl';
import { MUSIC_KEY, createMusic } from '~/composables/useMusic';
import {
  AUTOMATION_KEY,
  createAutomation,
  unavailableAutomation,
} from '~/composables/useAutomation';

crumb('device: setup');
const route = useRoute();
const deviceId = String(route.params.id);
const store = useControllerStore();
// Step-by-step mode (after this screen froze the page): cards first, one at a time, then live.
const stepsOn = route.query.steps === '1' || stepModeOn();
let openLive = () => {};
const startGate = stepsOn ? new Promise<void>((r) => (openLive = r)) : undefined;
if (stepsOn) crumb('steps: on');
provide(STEPS_KEY, { on: stepsOn, done: () => openLive() });
const c = useDeviceControl(deviceId, { startGate });
crumb('device: control ready');
provide(DEVICE_KEY, c);

const base = `/devices/${deviceId}`;
const deviceName = computed(
  () => c.state.value.device?.name ?? store.devices.find((d) => d.id === deviceId)?.name ?? 'Mac',
);

const music = createMusic(c, deviceId);
provide(MUSIC_KEY, music);
crumb('device: music ready');
// Scenes are new; if they fail to set up, the rest of the Mac screen still opens.
let automation;
try {
  automation = createAutomation(c, deviceId);
} catch (e) {
  console.error('[MacPilot] scenes unavailable', e);
  automation = unavailableAutomation(c, describeError(e));
}
provide(AUTOMATION_KEY, automation);
crumb('device: scenes ready');
onMounted(() => {
  crumb('device: shown');
  // If this screen freezes the page, the next start opens the step log instead (utils/diag.ts).
  armScreenGuard(location.pathname);
  // A reload or closing the tab is not a freeze (a frozen page can't run pagehide).
  const disarm = () => disarmScreenGuard();
  // Stayed up: no freeze, so the next visit opens normally again.
  const guardTimer = setTimeout(() => {
    disarm();
    setStepMode(false);
  }, 8000);
  window.addEventListener('pagehide', disarm);
  onBeforeUnmount(() => {
    clearTimeout(guardTimer);
    window.removeEventListener('pagehide', disarm);
    disarm();
  });
  // Mark time passing after the screen appears, to place a freeze precisely in the step log.
  requestAnimationFrame(() => crumb('device: first frame'));
  // Only the Control tab adds cards one by one; elsewhere start live at once.
  if (stepsOn && !onControl.value) openLive();
  for (const ms of [100, 300, 600, 1200, 2500]) setTimeout(() => crumb(`device: +${ms} ms`), ms);
});
onBeforeUnmount(() => music.dispose());

// Page transition direction: tabs cross-fade; sub-pages push in from the right and pop back.
const SUB_PAGES = ['/cpu', '/power', '/connection', '/activity', '/automations'];
const EDITORS = ['/scene', '/schedule'];
const depth = (path: string) =>
  EDITORS.some((p) => path.endsWith(p)) ? 2 : SUB_PAGES.some((p) => path.endsWith(p)) ? 1 : 0;
const pageTransition = ref('mp-page');
const stopGuard = useRouter().beforeEach((to, from) => {
  const d = depth(to.path) - depth(from.path);
  pageTransition.value = d > 0 ? 'mp-push' : d < 0 ? 'mp-pop' : 'mp-page';
});
onBeforeUnmount(stopGuard);
const onControl = computed(() => route.path === base || route.path === `${base}/`);
const showMini = computed(
  () => music.hasTrack.value && !onControl.value && !route.path.startsWith(`${base}/media`),
);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)));
onBeforeUnmount(() => tick && clearInterval(tick));
const staleNote = computed(() => {
  if (c.ready.value || !c.updatedAt.value) return null;
  return `Last seen ${ago(now.value - c.updatedAt.value)}`;
});

const tabs = [
  { to: '', label: 'Control', icon: 'sliders' },
  { to: '/media', label: 'Music', icon: 'music' },
  { to: '/apps', label: 'Apps', icon: 'grid' },
  { to: '/monitor', label: 'Monitor', icon: 'activity' },
  { to: '/settings', label: 'Settings', icon: 'gear' },
];
function isActive(to: string) {
  // Sub-pages highlight their parent tab.
  const sub: Record<string, string[]> = {
    '/settings': ['/activity', '/connection', '/notifications'],
    '/monitor': ['/cpu', '/power'],
  };
  if (sub[to]?.some((p) => route.path.startsWith(base + p))) return true;
  // Automations and its editors belong to Control.
  if (
    to === '' &&
    ['/automations', '/scene', '/schedule'].some((p) => route.path.startsWith(base + p))
  )
    return true;
  return to === ''
    ? route.path === base || route.path === `${base}/`
    : route.path.startsWith(base + to);
}
</script>

<template>
  <main :class="showMini ? 'pb-44' : 'pb-28'">
    <nav class="flex h-11 items-center pt-1" aria-label="Back">
      <NuxtLink
        to="/"
        class="mp-press -ml-1.5 flex h-11 items-center gap-0.5 pr-2 text-[17px] text-accent"
      >
        <MpIcon name="back" size="size-6" />My Macs
      </NuxtLink>
    </nav>

    <div v-if="c.setupError.value === 'not-paired'" class="flex flex-col gap-4">
      <MpLargeTitle :title="deviceName" />
      <UiNotice tone="warning">This phone is not paired with this Mac yet.</UiNotice>
      <UiButton @click="navigateTo('/pair')">Pair this phone</UiButton>
    </div>
    <template v-else-if="c.setupError.value">
      <MpLargeTitle :title="deviceName" />
      <UiNotice tone="danger" class="mt-4">{{ c.setupError.value }}</UiNotice>
    </template>

    <template v-else>
      <div class="mb-1">
        <MpCollapse :show="!!c.tokenError.value">
          <UiNotice tone="danger">{{ c.tokenError.value }}</UiNotice>
        </MpCollapse>
        <MpCollapse
          :show="
            !c.tokenError.value &&
            c.connection.value === 'connected' &&
            c.deviceOnline.value === false
          "
        >
          <UiNotice tone="info">
            Your Mac is not reachable. It may be asleep, shut down, offline, or MacPilot is not
            running.
          </UiNotice>
        </MpCollapse>
        <MpCollapse :show="c.paused.value && c.ready.value">
          <UiNotice tone="warning">
            Remote access is paused on the Mac. Turn it back on from the MacPilot menu on the Mac.
          </UiNotice>
        </MpCollapse>
        <MpCollapse :show="!!staleNote">
          <div
            class="flex items-start gap-3 rounded-tile bg-surface p-4 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-warning)_25%,transparent)]"
            role="status"
          >
            <MpIcon name="clock" size="size-[22px] shrink-0 text-warning" />
            <div class="min-w-0 flex-1">
              <p class="text-[16px] font-semibold">Showing last known values</p>
              <p class="mt-0.5 text-[14px] leading-snug text-text-2">
                {{ staleNote }}. Controls come back when your phone and Mac are both online. Nothing
                is queued.
              </p>
              <button
                class="mp-press mt-2 -ml-1 min-h-11 px-1 text-[15px] font-semibold text-accent"
                @click="c.resume()"
              >
                Try again
              </button>
            </div>
          </div>
        </MpCollapse>
        <MpCollapse :show="c.connection.value !== 'connected' && !!c.connectionReason.value">
          <p class="px-1 text-[13px] text-text-3">{{ c.connectionReason.value }}</p>
        </MpCollapse>
      </div>
      <div class="relative">
        <MpBoundary label="This screen" :reset-key="route.path">
          <NuxtPage :transition="{ name: pageTransition }" />
        </MpBoundary>
      </div>
      <Transition name="mp-drop">
        <MpMiniPlayer v-if="showMini" />
      </Transition>
      <MpNowPlaying />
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
            class="mp-press flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors duration-200"
            :class="isActive(t.to) ? 'text-accent' : 'text-text-3'"
            :aria-current="isActive(t.to) ? 'page' : undefined"
          >
            <span
              :key="isActive(t.to) ? 'on' : 'off'"
              :class="isActive(t.to) ? 'mp-pop-icon' : ''"
              aria-hidden="true"
            >
              <MpIcon :name="t.icon" size="size-[26px]" />
            </span>
            {{ t.label }}
          </NuxtLink>
        </li>
      </ul>
    </nav>
  </main>
</template>
