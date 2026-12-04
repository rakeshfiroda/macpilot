<script setup lang="ts">
const c = useDevice();
const device = computed(() => c.state.value.device);
const statusText: Record<string, string> = {
  sending: 'Sending…',
  accepted: 'Running…',
  succeeded: 'Done',
  failed: 'Failed',
  rejected: 'Rejected by Mac',
  expired: 'Expired',
  unsupported: 'Not supported',
  permission_denied: 'Permission needed',
  cancelled: 'Cancelled',
  timed_out: 'No response',
  result_unknown: 'Result unknown',
  send_failed: 'Not sent',
};
const labels: Record<string, string> = {
  'audio.output.setVolume': 'Volume',
  'audio.output.mute': 'Mute',
  'audio.output.unmute': 'Unmute',
  'audio.output.selectDevice': 'Output device',
  'audio.input.setVolume': 'Mic level',
  'audio.input.mute': 'Mute mic',
  'audio.input.unmute': 'Unmute mic',
  'audio.input.selectDevice': 'Microphone',
  'system.sleep': 'Sleep',
  'system.lock': 'Lock screen',
  'system.keepAwake': 'Remote Access Mode',
  'display.sleep': 'Display off',
  'display.adjustBrightness': 'Brightness',
  'apps.launch': 'Open app',
  'apps.activate': 'Switch app',
  'apps.quit': 'Quit app',
  'apps.forceQuit': 'Force quit app',
  'system.getInfo': 'Get info',
  'media.play': 'Play',
  'media.pause': 'Pause',
  'media.toggle': 'Play/Pause',
  'media.next': 'Next song',
  'media.previous': 'Previous song',
  'media.seek': 'Seek',
  'media.setRepeat': 'Repeat',
  'media.setShuffle': 'Shuffle',
  'media.setVolume': 'Player volume',
  'media.search': 'Search music',
  'media.playTrack': 'Play song',
  'media.openPlayer': 'Open YouTube Music',
  'browser.openTab': 'Open link',
  'browser.activateTab': 'Show tab',
  'browser.reloadTab': 'Reload tab',
  'browser.closeTabs': 'Close tabs',
};
const hidden = new Set([
  'state.requestSnapshot',
  'monitor.subscribe',
  'monitor.unsubscribe',
  'apps.icon',
  'apps.list',
  'media.getQueue',
  'browser.listTabs',
]);
const recent = computed(() => c.commands.value.filter((x) => !hidden.has(x.type)).slice(0, 10));
const ax = computed(() => c.state.value.permissions?.accessibility);
</script>

<template>
  <div class="flex flex-col gap-4">
    <UiCard>
      <h2 class="mb-2 text-[17px] font-semibold">Recent on this phone</h2>
      <p v-if="!recent.length" class="text-[14px] text-text-3">Nothing yet.</p>
      <TransitionGroup tag="ul" name="mp-fade" class="divide-y divide-border/60">
        <li
          v-for="cmd in recent"
          :key="cmd.commandId"
          class="flex items-center justify-between py-2.5 text-[15px]"
        >
          <span>{{ labels[cmd.type] ?? cmd.type }}</span>
          <span
            :title="cmd.error?.message"
            :class="
              cmd.status === 'succeeded'
                ? 'text-success'
                : ['sending', 'accepted'].includes(cmd.status)
                  ? 'text-text-2'
                  : 'text-danger'
            "
            >{{ statusText[cmd.status] ?? cmd.status }}</span
          >
        </li>
      </TransitionGroup>
    </UiCard>

    <UiCard>
      <h2 class="mb-2 text-[17px] font-semibold">This Mac</h2>
      <dl class="divide-y divide-border/60 text-[15px]">
        <div class="flex justify-between gap-4 py-2.5">
          <dt class="text-text-2">Model</dt>
          <dd class="truncate">{{ device?.model ?? '–' }}</dd>
        </div>
        <div class="flex justify-between gap-4 py-2.5">
          <dt class="text-text-2">macOS</dt>
          <dd>{{ device?.osVersion ?? '–' }}</dd>
        </div>
        <div class="flex justify-between gap-4 py-2.5">
          <dt class="text-text-2">MacPilot</dt>
          <dd>{{ device?.agentVersion ?? '–' }}</dd>
        </div>
        <div class="flex justify-between gap-4 py-2.5">
          <dt class="text-text-2">Accessibility</dt>
          <dd :class="ax ? 'text-success' : ax === false ? 'text-warning' : ''">
            {{ ax ? 'Allowed' : ax === false ? 'Not allowed' : '–' }}
          </dd>
        </div>
      </dl>
    </UiCard>
    <p class="px-1 text-[13px] leading-snug text-text-3">
      Automations arrive in a later MacPilot update. Remove this phone or pause remote access from
      the MacPilot menu on the Mac.
    </p>
  </div>
</template>
