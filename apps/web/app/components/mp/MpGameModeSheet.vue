<script setup lang="ts">
/**
 * Sets up Game Mode and Game Mode Off as two ordinary scenes on the Mac, after showing exactly
 * what each one does. Scenes already saved under those names are left as they are.
 */
import { failureMessage } from '~/composables/useDeviceControl';
import { GAME_MODE_PRESETS, gameModeScenes, stepText, type Scene } from '~/utils/automation';

defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: []; done: [] }>();

const a = useAutomation();
const busy = ref(false);
const error = ref('');

const missing = (scenes: Scene[]) =>
  scenes.filter(
    (s) => !a.scenes.value.some((x) => x.name.trim().toLowerCase() === s.name.toLowerCase()),
  );

async function saveAll(icon: Scene['icon'], legacy = false) {
  for (const s of missing(gameModeScenes(icon, undefined, legacy))) {
    const o = await a.saveScene(s);
    if (o.status !== 'succeeded') return o;
  }
  return null;
}

async function add() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    let failed = await saveAll('gamepad');
    // An older Mac app refuses the gamepad icon or the remembered-volume steps; the same scenes
    // with a bolt and a fixed volume still work there.
    if (failed?.error?.code === 'INVALID_PAYLOAD') failed = await saveAll('bolt', true);
    if (failed) error.value = failureMessage(failed);
    else emit('done');
  } finally {
    busy.value = false;
  }
}

function close() {
  error.value = '';
  emit('close');
}
</script>

<template>
  <MpConfirmSheet
    :open="open"
    title="Add Game Mode?"
    message="Adds two scenes to this Mac. You can change their steps later in Automations."
    confirm-label="Add Game Mode"
    icon="gamepad"
    :busy="busy"
    @confirm="add"
    @close="close"
  >
    <div class="mt-4 flex flex-col gap-3" data-testid="game-mode-steps">
      <MpGroup v-for="p in GAME_MODE_PRESETS" :key="p.name" :title="p.name">
        <ol class="px-4 py-2.5 text-[15px] leading-snug">
          <li v-for="(st, i) in p.steps" :key="i" class="flex gap-2 py-0.5">
            <span class="w-4 shrink-0 text-right text-text-3 tabular-nums">{{ i + 1 }}</span>
            <span>{{ stepText(st, a.appName) }}</span>
          </li>
        </ol>
      </MpGroup>
      <p class="px-1 text-[13px] leading-snug text-text-3">
        Apps quit normally, so one with unsaved work may stay open to ask. Music control stops while
        Chrome is closed.
      </p>
    </div>
    <MpCollapse :show="!!error" gap="pt-3">
      <UiNotice tone="danger">{{ error }}</UiNotice>
    </MpCollapse>
  </MpConfirmSheet>
</template>
