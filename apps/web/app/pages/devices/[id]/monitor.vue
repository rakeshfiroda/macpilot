<script setup lang="ts">
const c = useDevice();
c.useMonitor();
const m = computed(() => c.state.value.monitor);
const live = computed(() => c.ready.value && m.value?.live === true);
const cpu = computed(() => c.samples.value.map((h) => h.cpu));
const mem = computed(() => c.samples.value.map((h) => h.mem));
const cap = computed(() => c.cap('monitor.live'));

function bytes(n?: number) {
  if (n == null) return '–';
  const gb = n / 1024 ** 3;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}
function uptime(s?: number | null) {
  if (s == null) return '–';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const min = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${min} min` : `${min} min`;
}
const pressureTone: Record<string, string> = {
  normal: 'text-success',
  warning: 'text-warning',
  critical: 'text-danger',
};
const thermalText: Record<string, string> = {
  nominal: 'Normal',
  fair: 'Warm',
  serious: 'Hot',
  critical: 'Critical',
};
const memPct = computed(() => {
  const x = m.value?.memory;
  return x?.totalBytes ? Math.round(((x.usedBytes ?? 0) / x.totalBytes) * 100) : null;
});
const diskUsedPct = computed(() => {
  const x = m.value?.disk;
  return x?.totalBytes
    ? Math.round(((x.totalBytes - (x.freeBytes ?? 0)) / x.totalBytes) * 100)
    : null;
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="flex items-center gap-2 text-[13px] text-text-3" role="status">
      <span
        class="size-2 rounded-full transition-colors"
        :class="live ? 'bg-success' : 'bg-text-3'"
        aria-hidden="true"
      />
      {{
        live
          ? 'Live · updates every 2 seconds while this screen is open'
          : !c.ready.value
            ? 'Live stats appear when your Mac is connected.'
            : cap.enabled
              ? 'Starting…'
              : (cap.note ?? 'Unavailable')
      }}
    </p>

    <div class="grid grid-cols-2 gap-3">
      <UiCard>
        <p class="text-[13px] text-text-2">CPU</p>
        <p class="text-[28px] font-semibold tabular-nums tracking-tight">
          {{ live && m?.cpuPercent != null ? `${m.cpuPercent}%` : '–' }}
        </p>
        <MpSpark :values="cpu" label="CPU usage, last two minutes" class="text-accent" />
      </UiCard>
      <UiCard>
        <p class="text-[13px] text-text-2">Memory</p>
        <p class="text-[28px] font-semibold tabular-nums tracking-tight">
          {{ live && memPct != null ? `${memPct}%` : '–' }}
        </p>
        <MpSpark :values="mem" label="Memory usage, last two minutes" class="text-success" />
      </UiCard>
    </div>

    <UiCard>
      <dl class="divide-y divide-border/60 text-[15px]">
        <div class="flex justify-between py-2.5">
          <dt class="text-text-2">Memory</dt>
          <dd class="tabular-nums">
            {{ bytes(m?.memory?.usedBytes) }} of {{ bytes(m?.memory?.totalBytes) }}
            <span v-if="m?.memory?.pressure" :class="pressureTone[m.memory.pressure]"
              >· {{ m.memory.pressure }}</span
            >
          </dd>
        </div>
        <div class="flex justify-between py-2.5">
          <dt class="text-text-2">Disk free</dt>
          <dd class="tabular-nums">
            {{ bytes(m?.disk?.freeBytes)
            }}<span v-if="diskUsedPct != null" class="text-text-3"> · {{ diskUsedPct }}% used</span>
          </dd>
        </div>
        <div class="flex justify-between py-2.5">
          <dt class="text-text-2">Temperature</dt>
          <dd>{{ thermalText[c.state.value.power?.thermalState ?? ''] ?? '–' }}</dd>
        </div>
        <div class="flex justify-between py-2.5">
          <dt class="text-text-2">Up for</dt>
          <dd class="tabular-nums">{{ uptime(m?.uptimeSeconds) }}</dd>
        </div>
        <div v-if="c.state.value.power?.battery" class="flex justify-between py-2.5">
          <dt class="text-text-2">Battery</dt>
          <dd class="tabular-nums">
            {{ c.state.value.power.battery.percent }}%{{
              c.state.value.power.battery.charging ? ' · charging' : ''
            }}
          </dd>
        </div>
      </dl>
    </UiCard>
  </div>
</template>
