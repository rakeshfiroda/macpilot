<script setup lang="ts">
/** Battery, temperature and Remote Access Mode (keep the Mac awake so this phone can reach it). */
const c = useDevice();
const base = `/devices/${useRoute().params.id}`;
const power = computed(() => c.state.value.power);
const battery = computed(() => power.value?.battery ?? null);
const keepAwake = computed(() => power.value?.keepAwake);
const awakeCap = computed(() => c.cap('system.keepAwake'));
const timeText = computed(() => batteryTimeText(battery.value));

// Battery ring: stroke-dasharray on a circle of circumference C.
const R = 52;
const C = 2 * Math.PI * R;
const dash = computed(() => `${((battery.value?.percent ?? 0) / 100) * C} ${C}`);
const ringColor = computed(() => {
  const p = battery.value?.percent ?? 0;
  return battery.value?.charging ? 'text-success' : p <= 20 ? 'text-danger' : 'text-success';
});

const onlyWhileCharging = computed(() => keepAwake.value?.onlyWhileCharging === true);
const minPercent = computed(() => keepAwake.value?.minBatteryPercent ?? null);
const awakeStatus = computed(() => {
  const k = keepAwake.value;
  if (!k?.enabled) return 'Off. Your Mac may sleep when idle and go offline.';
  if (!k.active) {
    if (k.reason === 'battery_low') return 'Paused: the battery is below the limit.';
    if (k.reason === 'unplugged') return 'Waiting for the power adapter.';
    return 'On, but not active right now.';
  }
  if (k.until)
    return `On until ${new Date(k.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
  return 'On until you turn it off.';
});
/** Minutes left of a timed Remote Access period, so option changes keep the same end time. */
function remaining(): number | undefined {
  const u = keepAwake.value?.until;
  if (!u) return undefined;
  return Math.min(1440, Math.max(1, Math.ceil((u - Date.now()) / 60_000)));
}
async function set(opts: {
  enabled: boolean;
  durationMinutes?: number;
  onlyWhileCharging?: boolean;
  minBatteryPercent?: number;
}) {
  const payload: Parameters<typeof c.act<'system.keepAwake'>>[2] = { enabled: opts.enabled };
  if (opts.durationMinutes) payload.durationMinutes = opts.durationMinutes;
  if (opts.onlyWhileCharging !== undefined) payload.onlyWhileCharging = opts.onlyWhileCharging;
  if (opts.minBatteryPercent !== undefined) payload.minBatteryPercent = opts.minBatteryPercent;
  await c.act('keepAwake', 'system.keepAwake', payload);
}
function toggleAwake() {
  void set({ enabled: !keepAwake.value?.enabled });
}
function setOption(o: { onlyWhileCharging?: boolean; minBatteryPercent?: number }) {
  // The Mac applies these when Remote Access is turned on; resend with the same end time.
  void set({ enabled: true, durationMinutes: remaining(), ...o });
}
const durations = [
  { label: '1 hour', minutes: 60 },
  { label: '4 hours', minutes: 240 },
  { label: 'Until off', minutes: undefined },
] as const;
const limits = [10, 20, 50] as const;
</script>

<template>
  <div class="flex flex-col gap-4">
    <NuxtLink
      :to="`${base}/monitor`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Monitor
    </NuxtLink>
    <MpLargeTitle title="Power" />

    <section
      v-if="battery"
      class="flex items-center gap-5 rounded-tile bg-surface p-5"
      aria-label="Battery"
    >
      <svg viewBox="0 0 120 120" class="size-28 shrink-0 -rotate-90" aria-hidden="true">
        <circle
          cx="60"
          cy="60"
          :r="R"
          fill="none"
          stroke="currentColor"
          stroke-width="10"
          class="text-border"
        />
        <circle
          cx="60"
          cy="60"
          :r="R"
          fill="none"
          stroke="currentColor"
          stroke-width="10"
          stroke-linecap="round"
          :stroke-dasharray="dash"
          class="transition-[stroke-dasharray] duration-[600ms] [transition-timing-function:var(--spring)]"
          :class="ringColor"
        />
      </svg>
      <div class="min-w-0">
        <p class="text-[34px] leading-none font-bold">
          <MpNumber :value="battery.percent ?? null" />%
        </p>
        <p class="mt-1 flex items-center gap-1 text-[15px] text-text-2">
          <MpIcon v-if="battery.charging" name="bolt" size="size-4 text-success" />
          {{ battery.charging ? 'Charging' : battery.pluggedIn ? 'Plugged in' : 'On battery' }}
        </p>
        <p v-if="timeText" class="mt-0.5 text-[15px]">{{ timeText }}</p>
      </div>
    </section>
    <UiNotice v-else-if="c.ready.value" tone="info">This Mac has no battery.</UiNotice>

    <MpGroup
      v-if="battery && (battery.healthPercent != null || battery.cycleCount != null)"
      footer="Health is the battery's full charge compared with when it was new, as the battery reports it."
      data-testid="battery-health"
    >
      <MpRow
        v-if="battery.healthPercent != null"
        label="Battery health"
        :value="`${battery.healthPercent}%`"
        icon="battery"
        icon-bg="#34c759"
      />
      <MpRow
        v-if="battery.cycleCount != null"
        label="Charge cycles"
        :value="String(battery.cycleCount)"
        icon="refresh"
        icon-bg="#8e8e93"
      />
    </MpGroup>

    <MpGroup>
      <MpRow
        label="Temperature"
        :value="THERMAL_TEXT[power?.thermalState ?? ''] ?? '–'"
        icon="sun"
        icon-bg="#ff9500"
      />
    </MpGroup>

    <section class="rounded-tile bg-surface p-4" aria-labelledby="ram-title">
      <div class="flex items-start gap-3">
        <span
          class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent"
          aria-hidden="true"
        >
          <MpIcon name="cup" size="size-[18px]" />
        </span>
        <div class="min-w-0 flex-1">
          <h2 id="ram-title" class="text-[17px] font-semibold">Remote Access Mode</h2>
          <p class="text-[14px] text-text-2" role="status">{{ awakeStatus }}</p>
        </div>
        <button
          role="switch"
          :aria-checked="keepAwake?.enabled === true"
          aria-labelledby="ram-title"
          class="shrink-0 disabled:opacity-40"
          :disabled="!awakeCap.enabled || c.pending.keepAwake"
          @click="toggleAwake"
        >
          <MpToggle :on="keepAwake?.enabled === true" />
        </button>
      </div>
      <p class="mt-3 text-[13px] text-text-2">
        Keeps your Mac from sleeping when idle so this phone can reach it. The display can still
        turn off.
      </p>

      <div class="mt-4 grid grid-cols-3 gap-2">
        <button
          v-for="d in durations"
          :key="d.label"
          class="mp-press min-h-11 rounded-full bg-surface-2 text-[14px] font-medium disabled:opacity-40"
          :disabled="!awakeCap.enabled || c.pending.keepAwake"
          @click="set({ enabled: true, durationMinutes: d.minutes })"
        >
          {{ d.label }}
        </button>
      </div>

      <div class="mt-4 divide-y divide-border/60 overflow-hidden rounded-[14px] bg-surface-2">
        <button
          role="switch"
          :aria-checked="onlyWhileCharging"
          class="mp-press-row flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-[16px] disabled:opacity-40"
          :disabled="!awakeCap.enabled || c.pending.keepAwake"
          @click="setOption({ onlyWhileCharging: !onlyWhileCharging })"
        >
          Only while charging
          <MpToggle :on="onlyWhileCharging" />
        </button>
        <div class="flex min-h-12 items-center justify-between gap-3 px-4 text-[16px]">
          <span id="limit-label">Stop below</span>
          <div role="radiogroup" aria-labelledby="limit-label" class="flex gap-1">
            <button
              v-for="l in limits"
              :key="l"
              role="radio"
              :aria-checked="minPercent === l"
              class="mp-press min-h-9 rounded-full px-3 text-[14px] tabular-nums disabled:opacity-40"
              :class="minPercent === l ? 'bg-accent text-on-accent' : 'text-text-2'"
              :disabled="!awakeCap.enabled || c.pending.keepAwake"
              @click="setOption({ minBatteryPercent: l })"
            >
              {{ l }}%
            </button>
          </div>
        </div>
      </div>
      <p
        v-if="minPercent != null && !(limits as readonly number[]).includes(minPercent)"
        class="mt-2 text-[13px] text-text-2"
      >
        Currently stops below {{ minPercent }}% (set on the Mac).
      </p>
      <p class="mt-2 text-[13px] text-text-2">Changing an option turns Remote Access on.</p>
      <p v-if="c.errors.keepAwake" class="mt-2 text-[14px] text-danger" role="alert">
        {{ c.errors.keepAwake }}
      </p>
      <p v-if="awakeCap.note" class="mt-2 text-[13px] text-text-2">{{ awakeCap.note }}</p>
    </section>
  </div>
</template>
