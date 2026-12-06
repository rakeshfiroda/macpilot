<script setup lang="ts">
import type { Appearance } from '~/composables/useAppearance';

const c = useDevice();
const route = useRoute();
const deviceId = String(route.params.id);
const base = `/devices/${deviceId}`;
const auth = useAuth();
const store = useControllerStore();
const pwa = usePwa();
const push = usePush(deviceId);
onMounted(() => push.detect());
const { appearance, set: setAppearance } = useAppearance();
const { prefs, update } = usePrefs(deviceId);

const device = computed(() => c.state.value.device);
const ax = computed(() => c.state.value.permissions?.accessibility);
const browser = computed(() => c.state.value.browser);
const identity = computed(() => store.identities[deviceId]);

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)));
onBeforeUnmount(() => tick && clearInterval(tick));

const connectionText = computed(
  () =>
    ({
      connected: 'Connected',
      connecting: 'Connecting…',
      reconnecting: 'Reconnecting…',
      offline: 'Offline',
      failed: 'Failed',
    })[c.connection.value],
);
const appearances = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;
const appearanceModel = computed<Appearance>({
  get: () => appearance.value,
  set: (v) => setAppearance(v),
});
const todayCount = computed(() => {
  const d = new Date(now.value);
  d.setHours(0, 0, 0, 0);
  return c.history.value.filter((e) => e.at >= d.getTime()).length;
});
const statusValue = computed(() =>
  c.ready.value
    ? c.latency.value === null
      ? 'Connected'
      : `${c.latency.value} ms`
    : c.deviceOnline.value === false
      ? 'Mac offline'
      : connectionText.value,
);
const confirmSignOut = ref(false);

async function signOut() {
  await auth.signOut();
  await navigateTo('/login');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MpLargeTitle title="Settings" />

    <MpGroup title="This Mac">
      <MpRow label="Model" :value="device?.model" icon="display" icon-bg="#8e8e93" />
      <MpRow label="macOS" :value="device?.osVersion" icon="gear" icon-bg="#8e8e93" />
      <MpRow label="MacPilot" :value="device?.agentVersion" icon="download" icon-bg="#0a84ff" />
      <MpRow
        label="Accessibility"
        :value="ax ? 'Allowed' : ax === false ? 'Not allowed' : null"
        :tone="ax ? 'success' : ax === false ? 'warning' : undefined"
        icon="hand"
        icon-bg="#0a84ff"
      />
      <MpRow
        label="Chrome extension"
        :value="
          browser?.extensionConnected
            ? `Connected${browser.extensionVersion ? ` · ${browser.extensionVersion}` : ''}`
            : browser?.chromeRunning
              ? 'Not connected'
              : browser
                ? 'Chrome not running'
                : null
        "
        icon="globe"
        icon-bg="#34c759"
      />
    </MpGroup>

    <MpGroup title="Control tab" footer="Layouts and favorites are saved on this phone.">
      <MpRow label="Customize" :to="`${base}?customize=1`" icon="sliders" icon-bg="#5e5ce6" />
      <button
        role="switch"
        :aria-checked="prefs.hideUnsupported"
        class="mp-press-row block w-full text-left"
        @click="update((p) => ({ ...p, hideUnsupported: !p.hideUnsupported }))"
      >
        <MpRow label="Hide unsupported" icon="eye" icon-bg="#8e8e93">
          <MpToggle :on="prefs.hideUnsupported" />
        </MpRow>
      </button>
      <MpRow
        label="Scenes and schedules"
        :to="`${base}/automations`"
        icon="sparkles"
        icon-bg="#bf5af2"
      />
      <MpRow
        label="Activity"
        :value="todayCount ? `${todayCount} today` : ''"
        :to="`${base}/activity`"
        icon="clock"
        icon-bg="#ff9500"
      />
    </MpGroup>

    <MpGroup title="Appearance">
      <div class="p-2">
        <MpSegmented v-model="appearanceModel" :options="appearances" label="Appearance" />
      </div>
    </MpGroup>

    <MpAppVersion />

    <MpGroup title="Connection">
      <MpRow
        label="Status"
        :value="statusValue"
        :tone="c.ready.value ? 'success' : 'warning'"
        :to="`${base}/connection`"
        icon="wifi"
        icon-bg="#34c759"
      />
      <MpRow label="This phone" :value="identity?.name" icon="phone" icon-bg="#0a84ff" />
      <MpRow
        label="Notifications"
        :value="push.enabled.value ? 'On' : 'Off'"
        :to="`${base}/notifications`"
        icon="bell"
        icon-bg="#ff3b30"
      />
    </MpGroup>

    <MpGroup
      v-if="!pwa.standalone.value"
      title="Home Screen"
      footer="In Safari, tap Share, then Add to Home Screen. MacPilot then opens full screen and loads without a connection."
    >
      <MpRow label="Home Screen app" value="Not installed" icon="plus-square" icon-bg="#0a84ff" />
      <button
        v-if="pwa.canPrompt.value"
        class="mp-press-row block w-full px-4 py-3 text-left text-[16px] text-accent"
        @click="pwa.install()"
      >
        Install MacPilot
      </button>
    </MpGroup>

    <MpGroup title="Account">
      <MpRow label="Email" :value="auth.session.value?.email" />
      <MpRow label="My Macs" to="/" />
    </MpGroup>

    <MpGroup
      footer="Signing out removes MacPilot’s saved layouts, history and last known values from this phone."
    >
      <button
        class="mp-press-row block min-h-12 w-full px-4 text-center text-[16px] text-danger"
        @click="confirmSignOut = true"
      >
        Sign out
      </button>
    </MpGroup>

    <MpConfirmSheet
      :open="confirmSignOut"
      title="Sign out?"
      message="This phone stops controlling your Macs until you sign in again. Saved layouts, history and last known values are removed from this phone."
      confirm-label="Sign out"
      icon="power"
      destructive
      @confirm="signOut"
      @close="confirmSignOut = false"
    />
  </div>
</template>
