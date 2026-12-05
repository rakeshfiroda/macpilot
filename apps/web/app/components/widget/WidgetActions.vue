<script setup lang="ts">
/** Mac actions: Remote Access Mode, lock, display off, sleep (with confirmation). */
const c = useDevice();
const power = computed(() => c.state.value.power);
const keepAwake = computed(() => power.value?.keepAwake);

// Sleep: confirmation first (spec 9.1); afterwards the Mac goes offline by design.
const confirmSleep = ref(false);
const sleepSent = ref(false);
async function sleep() {
  const o = await c.act('sleep', 'system.sleep', {});
  confirmSleep.value = false;
  if (o.status === 'succeeded') sleepSent.value = true;
}
watch(c.deviceOnline, (on) => on && (sleepSent.value = false));

const awakeSheet = ref(false);
async function setKeepAwake(enabled: boolean, durationMinutes?: number) {
  const payload: { enabled: boolean; durationMinutes?: number } = { enabled };
  if (durationMinutes) payload.durationMinutes = durationMinutes;
  const o = await c.act('keepAwake', 'system.keepAwake', payload);
  if (o.status === 'succeeded') awakeSheet.value = false;
}
const awakeSubtitle = computed(() => {
  const k = keepAwake.value;
  if (!k?.enabled) return 'Off';
  if (!k.active) {
    if (k.reason === 'battery_low') return 'Paused: low battery';
    if (k.reason === 'unplugged') return 'Waiting for power';
    return 'Not active';
  }
  if (k.until)
    return `Until ${new Date(k.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return 'Until turned off';
});

const lockCap = computed(() => c.cap('system.lock'));
const displayCap = computed(() => c.cap('display.sleep'));
const sleepCap = computed(() => c.cap('system.sleep'));
const awakeCap = computed(() => c.cap('system.keepAwake'));
const needsAX = computed(() => c.ready.value && lockCap.value.reason === 'PERMISSION_REQUIRED');

const flash = ref<string | null>(null);
let flashTimer: ReturnType<typeof setTimeout> | null = null;
function done(msg: string) {
  flash.value = msg;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (flash.value = null), 2200);
}
async function lock() {
  if ((await c.act('lock', 'system.lock', {})).status === 'succeeded') done('Mac locked');
}
async function displayOff() {
  if ((await c.act('display', 'display.sleep', {})).status === 'succeeded')
    done('Display going to sleep');
}
const tileError = computed(
  () => c.errors.lock ?? c.errors.display ?? c.errors.keepAwake ?? c.errors.sleep ?? null,
);
</script>

<template>
  <div class="flex flex-col gap-3">
    <UiNotice v-if="sleepSent && c.deviceOnline.value === false" tone="info">
      Your Mac is asleep. Wake it on the Mac itself; MacPilot can't wake a sleeping Mac.
    </UiNotice>
    <section aria-label="Mac actions">
      <div class="grid grid-cols-2 gap-3">
        <MpTile
          title="Remote Access"
          :subtitle="awakeSubtitle"
          :on="keepAwake?.enabled === true"
          :pending="c.pending.keepAwake"
          :disabled="!awakeCap.enabled"
          :note="awakeCap.note"
          label="Remote Access Mode"
          @press="awakeSheet = true"
        >
          <template #icon><MpIcon name="cup" /></template>
        </MpTile>
        <MpTile
          title="Lock Screen"
          subtitle="Requires password"
          :pending="c.pending.lock"
          :disabled="!lockCap.enabled"
          :note="lockCap.note"
          @press="lock"
        >
          <template #icon><MpIcon name="lock" /></template>
        </MpTile>
        <MpTile
          title="Display Off"
          subtitle="Mac stays awake"
          :pending="c.pending.display"
          :disabled="!displayCap.enabled"
          :note="displayCap.note"
          @press="displayOff"
        >
          <template #icon><MpIcon name="display-off" /></template>
        </MpTile>
        <MpTile
          title="Sleep"
          subtitle="Goes offline"
          tone="danger"
          :pending="c.pending.sleep"
          :disabled="!sleepCap.enabled"
          :note="sleepCap.note"
          @press="confirmSleep = true"
        >
          <template #icon><MpIcon name="moon" /></template>
        </MpTile>
      </div>
      <Transition name="mp-fade">
        <p v-if="tileError" class="mt-3 text-[14px] text-danger" role="alert">{{ tileError }}</p>
        <p v-else-if="flash" class="mt-3 text-[14px] text-success" role="status">{{ flash }}</p>
      </Transition>
    </section>

    <UiNotice v-if="needsAX" tone="warning">
      Lock Screen needs permission. On the Mac, open the MacPilot menu and choose “Allow…”, or go to
      System Settings › Privacy &amp; Security › Accessibility.
    </UiNotice>
    <MpSheet
      :open="confirmSleep"
      title="Put your Mac to sleep?"
      description="Your Mac goes offline and stops responding to this phone. You'll need to wake it on the Mac itself."
      @close="confirmSleep = false"
    >
      <div class="flex flex-col gap-2">
        <UiButton variant="danger" :loading="c.pending.sleep" data-autofocus @click="sleep"
          >Sleep Mac</UiButton
        >
        <UiButton variant="secondary" @click="confirmSleep = false">Cancel</UiButton>
      </div>
    </MpSheet>

    <MpSheet
      :open="awakeSheet"
      title="Remote Access Mode"
      description="Keeps your Mac from sleeping when idle so this phone can reach it. The display can still turn off. It pauses on battery below the limit set on the Mac."
      @close="awakeSheet = false"
    >
      <div class="flex flex-col gap-2">
        <div class="grid grid-cols-3 gap-2">
          <UiButton
            variant="secondary"
            :disabled="c.pending.keepAwake"
            @click="setKeepAwake(true, 60)"
            >1 hour</UiButton
          >
          <UiButton
            variant="secondary"
            :disabled="c.pending.keepAwake"
            @click="setKeepAwake(true, 240)"
            >4 hours</UiButton
          >
          <UiButton variant="secondary" :disabled="c.pending.keepAwake" @click="setKeepAwake(true)"
            >Until off</UiButton
          >
        </div>
        <UiButton
          v-if="keepAwake?.enabled"
          variant="danger"
          :loading="c.pending.keepAwake"
          @click="setKeepAwake(false)"
          >Turn off</UiButton
        >
        <p v-if="c.errors.keepAwake" class="text-[14px] text-danger" role="alert">
          {{ c.errors.keepAwake }}
        </p>
        <UiButton variant="ghost" @click="awakeSheet = false">Cancel</UiButton>
      </div>
    </MpSheet>
  </div>
</template>
