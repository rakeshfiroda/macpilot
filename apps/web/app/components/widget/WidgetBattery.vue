<script setup lang="ts">
const c = useDevice();
const battery = computed(() => c.state.value.power?.battery ?? null);
function batteryText(b: NonNullable<typeof battery.value>) {
  const parts = [`${b.percent}%`];
  if (b.charging) parts.push('charging');
  else if (b.pluggedIn) parts.push('on power');
  if (b.minutesRemaining && !b.pluggedIn)
    parts.push(`${Math.floor(b.minutesRemaining / 60)} h ${b.minutesRemaining % 60} min left`);
  return parts.join(' · ');
}
</script>

<template>
  <UiCard v-if="battery">
    <div class="flex items-center gap-3">
      <div
        class="flex size-10 items-center justify-center rounded-full bg-surface-2"
        aria-hidden="true"
      >
        <MpIcon :name="battery.charging ? 'bolt' : 'battery'" />
      </div>
      <div class="min-w-0 flex-1">
        <h2 class="text-[15px] font-semibold">Battery</h2>
        <p class="truncate text-[14px] text-text-2">{{ batteryText(battery) }}</p>
      </div>
      <div class="h-2 w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div
          class="h-full origin-left transition-transform duration-500 ease-out"
          :class="battery.percent! <= 20 && !battery.pluggedIn ? 'bg-danger' : 'bg-success'"
          :style="{ transform: `scaleX(${(battery.percent ?? 0) / 100})` }"
        />
      </div>
    </div>
  </UiCard>
</template>
