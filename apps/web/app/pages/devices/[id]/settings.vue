<script setup lang="ts">
import type { Appearance } from '~/composables/useAppearance';

const c = useDevice();
const route = useRoute();
const deviceId = String(route.params.id);
const base = `/devices/${deviceId}`;
const auth = useAuth();
const store = useControllerStore();
const pwa = usePwa();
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
const macText = computed(() =>
  c.deviceOnline.value === true
    ? 'Online'
    : c.deviceOnline.value === false
      ? 'Not reachable'
      : 'Checking…',
);
const lastUpdate = computed(() =>
  c.updatedAt.value ? ago(now.value - c.updatedAt.value) : 'Never',
);
const build = String(useRuntimeConfig().app.buildId ?? '').slice(0, 8) || 'dev';
const offlineText = computed(
  () =>
    ({
      active: 'Ready',
      registering: 'Setting up…',
      failed: 'Unavailable',
      unsupported: 'Not supported here',
      off: 'Off in development',
    })[pwa.workerState.value],
);

const appearances: Array<{ id: Appearance; label: string }> = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
];

async function signOut() {
  await auth.signOut();
  await navigateTo('/login');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MpGroup title="This Mac">
      <MpRow label="Model" :value="device?.model" />
      <MpRow label="macOS" :value="device?.osVersion" />
      <MpRow label="MacPilot" :value="device?.agentVersion" />
      <MpRow
        label="Accessibility"
        :value="ax ? 'Allowed' : ax === false ? 'Not allowed' : null"
        :tone="ax ? 'success' : ax === false ? 'warning' : undefined"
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
      />
    </MpGroup>

    <MpGroup title="Control tab" footer="Layouts and favorites are saved on this phone.">
      <NuxtLink :to="{ path: base, query: { customize: '1' } }" class="mp-press block">
        <MpRow label="Customize widgets">
          <MpIcon name="chevron" class="text-text-3" />
        </MpRow>
      </NuxtLink>
      <button
        role="switch"
        :aria-checked="prefs.hideUnsupported"
        class="block w-full text-left"
        @click="update((p) => ({ ...p, hideUnsupported: !p.hideUnsupported }))"
      >
        <MpRow label="Hide unsupported controls">
          <MpToggle :on="prefs.hideUnsupported" />
        </MpRow>
      </button>
    </MpGroup>

    <MpGroup title="Activity">
      <NuxtLink :to="`${base}/activity`" class="mp-press block">
        <MpRow label="Command history">
          <span class="flex items-center gap-1 text-text-2">
            {{ c.history.value.length || '' }}
            <MpIcon name="chevron" class="text-text-3" />
          </span>
        </MpRow>
      </NuxtLink>
    </MpGroup>

    <MpGroup title="Appearance">
      <div class="p-2">
        <div
          class="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1"
          role="radiogroup"
          aria-label="Appearance"
        >
          <button
            v-for="a in appearances"
            :key="a.id"
            role="radio"
            :aria-checked="appearance === a.id"
            class="min-h-10 rounded-lg text-[15px] font-medium transition-[background-color,color,box-shadow] duration-200"
            :class="appearance === a.id ? 'bg-surface text-text shadow-sm' : 'text-text-2'"
            @click="setAppearance(a.id)"
          >
            {{ a.label }}
          </button>
        </div>
      </div>
    </MpGroup>

    <MpGroup title="Connection">
      <MpRow
        label="Realtime"
        :value="connectionText"
        :tone="c.connection.value === 'connected' ? 'success' : 'warning'"
      />
      <p v-if="c.connectionReason.value" class="px-4 py-2.5 text-[14px] text-text-3">
        {{ c.connectionReason.value }}
      </p>
      <MpRow
        label="Mac"
        :value="macText"
        :tone="
          c.deviceOnline.value ? 'success' : c.deviceOnline.value === false ? 'warning' : undefined
        "
      />
      <MpRow
        label="Mac response"
        :value="c.latency.value === null ? 'Not measured yet' : `${c.latency.value} ms typical`"
      />
      <MpRow label="Last update" :value="lastUpdate" />
      <MpRow
        label="Network"
        :value="pwa.online.value ? 'Online' : 'Offline'"
        :tone="pwa.online.value ? undefined : 'warning'"
      />
      <MpRow label="Offline support" :value="offlineText" />
      <MpRow label="App version" :value="build" />
    </MpGroup>

    <MpGroup
      title="This phone"
      footer="To remove this phone or pause remote access, use the MacPilot menu on the Mac."
    >
      <MpRow label="Name" :value="identity?.name" />
      <MpRow
        label="Paired"
        :value="identity ? new Date(identity.createdAt).toLocaleDateString() : null"
      />
      <MpRow
        label="Home Screen app"
        :value="pwa.standalone.value ? 'Installed' : 'Not installed'"
      />
      <p v-if="!pwa.standalone.value" class="px-4 py-2.5 text-[14px] leading-snug text-text-3">
        In Safari, tap Share, then Add to Home Screen. MacPilot then opens full screen and loads
        without a connection.
      </p>
      <button
        v-if="!pwa.standalone.value && pwa.canPrompt.value"
        class="block w-full px-4 py-3 text-left text-[16px] text-accent"
        @click="pwa.install()"
      >
        Install MacPilot
      </button>
    </MpGroup>

    <MpGroup title="Account">
      <MpRow label="Email" :value="auth.session.value?.email" />
      <NuxtLink to="/" class="mp-press block">
        <MpRow label="My Macs"><MpIcon name="chevron" class="text-text-3" /></MpRow>
      </NuxtLink>
      <button class="block w-full px-4 py-3 text-left text-[16px] text-danger" @click="signOut">
        Sign out
      </button>
    </MpGroup>
    <p class="px-4 text-[13px] leading-snug text-text-3">
      Signing out removes MacPilot’s saved layouts, history and last known values from this phone.
    </p>
  </div>
</template>
