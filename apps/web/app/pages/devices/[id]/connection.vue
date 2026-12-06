<script setup lang="ts">
/** How fast the Mac answers, and the connection diagnostics. Only measured values. */
const c = useDevice();
const base = `/devices/${useRoute().params.id}`;
const pwa = usePwa();

const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)));
onBeforeUnmount(() => tick && clearInterval(tick));

/** The last 10 measured answers, oldest first. */
const recent = computed(() =>
  c.history.value
    .filter((e) => e.ms !== undefined)
    .slice(0, 10)
    .reverse()
    .map((e) => ({ id: e.id, ms: e.ms!, label: commandLabel(e.type) })),
);
const typical = computed(() => c.latency.value);
const max = computed(() => Math.max(1, ...recent.value.map((r) => r.ms)));
const slow = computed(() => recent.value.filter((r) => isSlow(r.ms, typical.value)).length);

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
const build = `${useAppUpdate().current.sha} · ${buildDate(useAppUpdate().current.time)}`;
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
</script>

<template>
  <div class="flex flex-col gap-5">
    <NuxtLink
      :to="`${base}/settings`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Settings
    </NuxtLink>
    <MpLargeTitle title="Connection" />

    <section class="rounded-tile bg-surface p-4" aria-labelledby="speed-title">
      <h2 id="speed-title" class="text-[15px] font-semibold">How fast your Mac answers</h2>
      <p class="mt-1 text-[34px] leading-none font-bold tabular-nums">
        <template v-if="typical !== null"
          ><MpNumber :value="typical" /><span class="text-[17px] font-semibold text-text-2">
            ms</span
          ></template
        >
        <template v-else>–</template>
      </p>
      <p class="mt-1 text-[13px] text-text-2">
        {{
          typical !== null
            ? 'Typical time from tap to answer, measured on this phone'
            : 'Send a few commands to measure it'
        }}
      </p>
      <div
        v-if="recent.length"
        class="mt-4 flex h-20 items-end gap-1.5"
        role="img"
        :aria-label="`Last ${recent.length} answers: ${recent.map((r) => r.ms + ' ms').join(', ')}`"
      >
        <span
          v-for="r in recent"
          :key="r.id"
          class="flex-1 origin-bottom rounded-t-[4px]"
          :class="isSlow(r.ms, typical) ? 'bg-warning' : 'bg-accent'"
          :style="{ height: `${Math.max(6, (r.ms / max) * 100)}%` }"
        />
      </div>
      <p v-if="recent.length" class="mt-2 text-[13px] text-text-2">
        Last {{ recent.length }} answers{{
          slow ? ` · ${slow} slow ${slow === 1 ? 'answer' : 'answers'}` : ' · none slow'
        }}
      </p>
    </section>

    <MpGroup title="Details">
      <MpRow
        label="Realtime"
        :value="connectionText"
        :tone="c.connection.value === 'connected' ? 'success' : 'warning'"
      />
      <p v-if="c.connectionReason.value" class="px-4 py-2.5 text-[14px] text-text-2">
        {{ c.connectionReason.value }}
      </p>
      <MpRow
        label="Mac"
        :value="macText"
        :tone="
          c.deviceOnline.value ? 'success' : c.deviceOnline.value === false ? 'warning' : undefined
        "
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
    <p class="px-4 text-[13px] leading-snug text-text-2">
      Answers travel phone → cloud relay → Mac and back. If they're slow, check the Mac's Wi-Fi and
      that it isn't asleep.
    </p>
  </div>
</template>
