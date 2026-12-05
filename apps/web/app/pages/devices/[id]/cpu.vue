<script setup lang="ts">
/** CPU and memory over the last two minutes. Tap or drag the chart to read a point. */
const c = useDevice();
c.useMonitor();
const base = `/devices/${useRoute().params.id}`;
const live = computed(() => c.ready.value && c.state.value.monitor?.live === true);
const samples = computed(() => c.samples.value);
const cpuStats = computed(() => seriesStats(samples.value.map((s) => s.cpu)));
const memStats = computed(() => seriesStats(samples.value.map((s) => s.mem)));

const W = 320;
const H = 180;
const CAP = 60;
const x = (i: number, n: number) => W - (n - 1 - i) * (W / (CAP - 1));
const y = (v: number) => H - (Math.min(100, Math.max(0, v)) / 100) * H;
function path(key: 'cpu' | 'mem') {
  const v = samples.value;
  if (v.length < 2) return '';
  return v
    .map((s, i) => `${i ? 'L' : 'M'}${x(i, v.length).toFixed(1)},${y(s[key]).toFixed(1)}`)
    .join(' ');
}
const cpuPath = computed(() => path('cpu'));
const memPath = computed(() => path('mem'));
const cpuArea = computed(() =>
  cpuPath.value ? `${cpuPath.value} L${W},${H} L${x(0, samples.value.length)},${H} Z` : '',
);

// Inspect: the nearest sample to the finger.
const svg = ref<SVGSVGElement | null>(null);
const inspect = ref<number | null>(null);
// The lines scroll one step per new sample (paused while inspecting a point).
const lines = ref<SVGGElement | null>(null);
useChartScroll(
  lines,
  () => W / (CAP - 1),
  () => (inspect.value === null ? samples.value.at(-1)?.t : undefined),
);

function pick(e: PointerEvent) {
  const el = svg.value;
  const n = samples.value.length;
  if (!el || n < 2) return;
  const r = el.getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width) * W;
  const i = Math.round(n - 1 - (W - px) / (W / (CAP - 1)));
  inspect.value = Math.min(n - 1, Math.max(0, i));
}
function down(e: PointerEvent) {
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  pick(e);
}
const point = computed(() => {
  const i = inspect.value;
  const s = i == null ? null : samples.value[i];
  if (!s) return null;
  const ago = Math.max(0, Math.round((samples.value[samples.value.length - 1]!.t - s.t) / 1000));
  return { x: x(i!, samples.value.length), s, ago };
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <NuxtLink
      :to="`${base}/monitor`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Monitor
    </NuxtLink>
    <MpLargeTitle
      title="CPU"
      :subtitle="
        live && c.state.value.monitor?.cpuPercent != null
          ? `${Math.round(c.state.value.monitor.cpuPercent)}% now`
          : 'Waiting for live data'
      "
    />

    <section class="rounded-tile bg-surface p-4" aria-label="Usage, last two minutes">
      <div class="mb-3 flex items-center gap-4 text-[13px] text-text-2">
        <span class="flex items-center gap-1.5"
          ><span class="size-2 rounded-full bg-accent" aria-hidden="true" />CPU</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="size-2 rounded-full bg-success" aria-hidden="true" />Memory</span
        >
        <span class="ml-auto tabular-nums">
          <template v-if="point"
            >{{ point.ago ? `${point.ago} s ago` : 'Now' }} · CPU {{ Math.round(point.s.cpu) }}% ·
            Mem {{ Math.round(point.s.mem) }}%</template
          >
          <template v-else>Last 2 min</template>
        </span>
      </div>
      <svg
        ref="svg"
        :viewBox="`0 0 ${W} ${H}`"
        class="h-48 w-full touch-none overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label="CPU and memory usage over the last two minutes"
        data-no-drag
        @pointerdown="down"
        @pointermove="(e) => e.buttons && pick(e)"
        @pointerup="inspect = null"
        @pointercancel="inspect = null"
      >
        <g
          class="text-border"
          stroke="currentColor"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        >
          <line
            v-for="g in [0, 25, 50, 75, 100]"
            :key="g"
            x1="0"
            :x2="W"
            :y1="y(g)"
            :y2="y(g)"
            opacity="0.5"
            vector-effect="non-scaling-stroke"
          />
        </g>
        <g ref="lines">
          <path :d="cpuArea" class="text-accent" fill="currentColor" opacity="0.12" />
          <path
            :d="memPath"
            class="text-success"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
            stroke-linejoin="round"
          />
          <path
            :d="cpuPath"
            class="text-accent"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
            stroke-linejoin="round"
          />
        </g>
        <line
          v-if="point"
          :x1="point.x"
          :x2="point.x"
          y1="0"
          :y2="H"
          class="text-text-2"
          stroke="currentColor"
          stroke-dasharray="4 4"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div class="mt-1 flex justify-between text-[11px] text-text-3" aria-hidden="true">
        <span>2 min ago</span><span>Now</span>
      </div>
    </section>

    <div class="grid grid-cols-2 gap-3">
      <div class="rounded-[18px] bg-surface p-4">
        <p class="text-[13px] text-text-2">CPU average</p>
        <p class="text-[24px] font-bold tabular-nums">{{ cpuStats ? `${cpuStats.avg}%` : '–' }}</p>
        <p class="text-[13px] text-text-2 tabular-nums">
          Peak {{ cpuStats ? `${cpuStats.peak}%` : '–' }}
        </p>
      </div>
      <div class="rounded-[18px] bg-surface p-4">
        <p class="text-[13px] text-text-2">Memory average</p>
        <p class="text-[24px] font-bold tabular-nums">{{ memStats ? `${memStats.avg}%` : '–' }}</p>
        <p class="text-[13px] text-text-2 tabular-nums">
          Peak {{ memStats ? `${memStats.peak}%` : '–' }}
        </p>
      </div>
    </div>
    <p class="px-1 text-[13px] text-text-2">
      Measured on the Mac every 2 seconds while this screen is open. Updates stop when you leave.
    </p>
  </div>
</template>
