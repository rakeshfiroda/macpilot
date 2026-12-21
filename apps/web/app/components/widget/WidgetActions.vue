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

const route = useRoute();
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

// Microphone: same intent key as the Microphone card and the favorite, so all agree at once.
const micCap = computed(() => c.cap('audio.input.mute'));
const micMuted = computed(
  () =>
    (c.intents['input.mute'] as boolean | undefined) ?? c.state.value.audio?.input?.muted ?? null,
);
const micName = computed(() => c.state.value.audio?.input?.deviceName ?? null);
function toggleMic() {
  if (micMuted.value === null || c.pending['input.mute']) return;
  const want = !micMuted.value;
  void c.actIntent('input.mute', want, want ? 'audio.input.mute' : 'audio.input.unmute', {});
}
// Dark Mode: the Mac follows macOS's own switch; the tile shows the requested mode at once.
const appearanceCap = computed(() => c.cap('display.appearance'));
const dark = computed(
  () =>
    (c.intents.appearance as boolean | undefined) ??
    (c.state.value.display?.appearance ? c.state.value.display.appearance === 'dark' : null),
);
function toggleAppearance() {
  if (dark.value === null || c.pending.appearance) return;
  const want = !dark.value;
  void c.actIntent('appearance', want, 'system.setAppearance', { mode: want ? 'dark' : 'light' });
}
const lockCap = computed(() => c.cap('system.lock'));
const displayCap = computed(() => c.cap('display.sleep'));
const wakeCap = computed(() => c.cap('display.wake'));
/** The Mac reports whether its screens are off (newer app); undefined on older ones. */
const screenAsleep = computed(() =>
  c.ready.value ? (c.state.value.display?.asleep ?? null) : null,
);
/** One tile that follows the screen when the Mac reports it; otherwise both tiles. */
const separateScreenOn = computed(() => screenAsleep.value === null);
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
async function screenOn() {
  if ((await c.act('display', 'display.wake', {})).status === 'succeeded')
    done('Screen on. If the Mac locked, it shows the lock screen.');
}
const tileError = computed(
  () =>
    c.errors['input.mute'] ??
    c.errors.appearance ??
    c.errors.lock ??
    c.errors.display ??
    c.errors.keepAwake ??
    c.errors.sleep ??
    null,
);
</script>

<template>
  <div class="flex flex-col gap-3">
    <UiNotice v-if="sleepSent && c.deviceOnline.value === false" tone="info">
      Your Mac is asleep. Wake it on the Mac itself; MacPilot can't wake a sleeping Mac.
    </UiNotice>
    <section aria-label="Mac actions">
      <h2 class="mb-2 px-1 text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase">
        Mac
      </h2>
      <div class="grid grid-cols-2 gap-3">
        <MpTile
          title="Remote Access"
          :subtitle="awakeSubtitle"
          :on="keepAwake?.enabled === true"
          :pending="c.pending.keepAwake"
          :disabled="!awakeCap.enabled"
          :note="awakeCap.note"
          label="Remote Access Mode"
          @press="navigateTo(`/devices/${route.params.id}/power`)"
        >
          <template #icon><MpIcon name="cup" /></template>
        </MpTile>
        <MpTile
          :title="micMuted ? 'Mic Off' : 'Mic On'"
          :subtitle="micMuted === null ? 'Microphone' : (micName ?? 'Microphone')"
          :on="micMuted === true"
          :pending="c.pending['input.mute']"
          :disabled="!micCap.enabled || micMuted === null"
          :note="micCap.note"
          :label="micMuted ? 'Unmute microphone' : 'Mute microphone'"
          @press="toggleMic"
        >
          <template #icon>
            <Transition name="mp-icon">
              <MpIcon :key="micMuted ? 'off' : 'on'" :name="micMuted ? 'mic-off' : 'mic'" />
            </Transition>
          </template>
        </MpTile>
        <MpTile
          :title="dark ? 'Dark Mode' : 'Light Mode'"
          :subtitle="dark === null ? 'Appearance' : dark ? 'Tap for Light' : 'Tap for Dark'"
          :on="dark === true"
          :pending="c.pending.appearance"
          :disabled="!appearanceCap.enabled || dark === null"
          :note="appearanceCap.note"
          :label="dark ? 'Switch the Mac to Light Mode' : 'Switch the Mac to Dark Mode'"
          data-testid="tile-appearance"
          @press="toggleAppearance"
        >
          <template #icon><MpIcon name="appearance" /></template>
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
          v-if="screenAsleep === true"
          title="Screen On"
          subtitle="Screen is off"
          data-testid="tile-screen"
          :pending="c.pending.display"
          :disabled="!wakeCap.enabled"
          :note="wakeCap.note"
          @press="screenOn"
        >
          <template #icon><MpIcon name="display" /></template>
        </MpTile>
        <MpTile
          v-else
          title="Display Off"
          subtitle="Mac stays awake"
          data-testid="tile-screen"
          :pending="c.pending.display"
          :disabled="!displayCap.enabled"
          :note="displayCap.note"
          @press="displayOff"
        >
          <template #icon><MpIcon name="display-off" /></template>
        </MpTile>
        <MpTile
          v-if="separateScreenOn"
          title="Screen On"
          subtitle="Like touching a key"
          data-testid="tile-screen-on"
          :pending="c.pending.display"
          :disabled="!wakeCap.enabled"
          :note="wakeCap.note"
          @press="screenOn"
        >
          <template #icon><MpIcon name="display" /></template>
        </MpTile>
        <MpTile
          :class="separateScreenOn ? '' : 'col-span-2'"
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
    <MpConfirmSheet
      :open="confirmSleep"
      title="Put your Mac to sleep?"
      message="Your Mac goes offline and stops responding to this phone. You'll need to wake it on the Mac itself."
      confirm-label="Sleep now"
      icon="moon"
      destructive
      :busy="c.pending.sleep"
      @confirm="sleep"
      @close="confirmSleep = false"
    />
  </div>
</template>
