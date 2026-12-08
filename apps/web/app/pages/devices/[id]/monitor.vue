<script setup lang="ts">
/** Monitor overview: live CPU and memory, battery, disk and temperature. Details open below. */
const c = useDevice();
c.useMonitor();
const base = `/devices/${useRoute().params.id}`;
const m = computed(() => c.state.value.monitor);
const live = computed(() => c.ready.value && m.value?.live === true);
const cpu = computed(() => c.samples.value.map((h) => h.cpu));
const mem = computed(() => c.samples.value.map((h) => h.mem));
const stamp = computed(() => c.samples.value.at(-1)?.t);
const cap = computed(() => c.cap('monitor.live'));
const battery = computed(() => c.state.value.power?.battery ?? null);
const thermal = computed(() => c.state.value.power?.thermalState ?? null);

// Older Mac apps don't send topApps; the card then stays hidden.
const topApps = computed(() => (live.value ? (m.value?.topApps ?? null) : null));
const cpuText = (p: number) => (p < 0.1 ? '<0.1%' : `${p >= 10 ? Math.round(p) : p.toFixed(1)}%`);

const memPct = computed(() => {
  const x = m.value?.memory;
  return x?.totalBytes ? Math.round(((x.usedBytes ?? 0) / x.totalBytes) * 100) : null;
});
const pressureText: Record<string, string> = {
  normal: 'Pressure normal',
  warning: 'Pressure high',
  critical: 'Pressure critical',
};
const statusText = computed(() =>
  live.value
    ? 'Live · every 2 seconds while open'
    : !c.ready.value
      ? 'Appears when your Mac is connected'
      : cap.value.enabled
        ? 'Starting…'
        : (cap.value.note ?? 'Unavailable'),
);
</script>

<template>
  <div class="flex flex-col gap-3.5">
    <MpLargeTitle title="Monitor" :subtitle="statusText" :tone="live ? 'success' : undefined" />

    <NuxtLink :to="`${base}/cpu`" class="mp-press block" aria-label="CPU details">
      <MpStat
        label="CPU"
        :value="live && m?.cpuPercent != null ? m.cpuPercent : null"
        unit="%"
        note="last 2 min ›"
        :values="cpu"
        :stamp="stamp"
        color="text-accent"
        spark-label="CPU usage, last two minutes"
      />
    </NuxtLink>
    <MpStat
      label="Memory"
      :value="live ? memPct : null"
      unit="%"
      :note="
        m?.memory?.totalBytes
          ? `${formatBytes(m.memory.usedBytes)} of ${formatBytes(m.memory.totalBytes)}${
              m.memory.pressure ? ' · ' + pressureText[m.memory.pressure] : ''
            }`
          : undefined
      "
      :values="mem"
      :stamp="stamp"
      color="text-success"
      spark-label="Memory usage, last two minutes"
    />

    <div class="grid grid-cols-3 gap-2.5">
      <NuxtLink
        :to="`${base}/power`"
        class="mp-press flex min-h-[92px] flex-col justify-between rounded-[18px] bg-surface p-3"
        aria-label="Battery and power"
      >
        <MpIcon name="battery" size="size-5" class="text-success" />
        <span>
          <span class="block text-[20px] font-bold"
            ><MpNumber :value="battery?.percent ?? null" /><template v-if="battery"
              >%</template
            ></span
          >
          <span class="block truncate text-[12px] text-text-2">{{
            battery ? (battery.charging ? 'Charging' : 'Battery') : 'Power'
          }}</span>
        </span>
      </NuxtLink>
      <div class="flex min-h-[92px] flex-col justify-between rounded-[18px] bg-surface p-3">
        <MpIcon name="grid" size="size-5" class="text-accent" />
        <span>
          <span class="block truncate text-[20px] font-bold tabular-nums">{{
            m?.disk?.freeBytes != null ? formatBytes(m.disk.freeBytes) : '–'
          }}</span>
          <span class="block truncate text-[12px] text-text-2">{{
            m?.disk?.totalBytes ? `free of ${formatBytes(m.disk.totalBytes)}` : 'Disk free'
          }}</span>
        </span>
      </div>
      <div class="flex min-h-[92px] flex-col justify-between rounded-[18px] bg-surface p-3">
        <MpIcon
          name="sun"
          size="size-5"
          :class="thermal === 'serious' || thermal === 'critical' ? 'text-danger' : 'text-warning'"
        />
        <span>
          <span class="block text-[20px] font-bold">{{
            thermal ? (THERMAL_TEXT[thermal] ?? '–') : '–'
          }}</span>
          <span class="block text-[12px] text-text-2">Temperature</span>
        </span>
      </div>
    </div>

    <MpGroup
      v-if="topApps"
      title="Busiest apps"
      footer="Your apps only, with their helpers counted together. Processor share of the whole Mac."
      data-testid="top-apps"
    >
      <p v-if="!topApps.length" class="px-4 py-3 text-[15px] text-text-2">Measuring…</p>
      <div
        v-for="a in topApps"
        :key="a.name"
        class="flex min-h-11 items-center gap-3 px-4 py-2 text-[15px]"
      >
        <span class="min-w-0 flex-1 truncate">{{ a.name }}</span>
        <span class="w-14 text-right text-text-2 tabular-nums">{{
          formatBytes(a.memoryBytes)
        }}</span>
        <span class="w-14 text-right font-semibold tabular-nums">{{ cpuText(a.cpuPercent) }}</span>
      </div>
    </MpGroup>

    <MpGroup>
      <MpRow
        label="Up for"
        :value="formatUptime(m?.uptimeSeconds)"
        icon="clock"
        icon-bg="#8e8e93"
      />
      <MpRow label="Power & Remote Access" :to="`${base}/power`" icon="bolt" icon-bg="#34c759" />
    </MpGroup>
  </div>
</template>
