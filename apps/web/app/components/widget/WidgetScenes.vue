<script setup lang="ts">
/**
 * Scenes: one tap runs a saved list of actions on the Mac. The tile shows what it does, then its
 * progress ("Step 2 of 4"); tapping a running scene stops it. Scenes that put the Mac to sleep
 * ask first and list their steps.
 */
import { needsConfirmation } from '@macpilot/protocol';
import {
  RUN_STATUS_TEXT,
  hasGameMode,
  sceneSummary,
  stepText,
  type Scene,
} from '~/utils/automation';

const c = useDevice();
const a = useAutomation();
const route = useRoute();
const base = computed(() => `/devices/${route.params.id}`);
const cap = computed(() => a.cap.value);

const runningOf = (id: string) => (a.running.value?.sceneId === id ? a.running.value : null);
const confirmFor = ref<Scene | null>(null);

function press(scene: Scene) {
  const r = runningOf(scene.id);
  if (r) return void a.cancel(r.runId);
  if (c.pending[`scene:${scene.id}`]) return;
  if (needsConfirmation(scene)) {
    confirmFor.value = scene;
    return;
  }
  void a.run(scene.id);
}
async function confirmRun() {
  const s = confirmFor.value;
  if (!s) return;
  await a.run(s.id, true);
  confirmFor.value = null;
}
function subtitle(scene: Scene): string {
  const r = runningOf(scene.id);
  if (r) return `Step ${r.step} of ${r.of} · Tap to stop`;
  if (c.pending[`scene:${scene.id}`]) return 'Starting…';
  return sceneSummary(scene);
}
const confirmMessage = computed(() => {
  const s = confirmFor.value;
  if (!s) return '';
  return `${s.steps.map((x) => stepText(x, a.appName)).join(', ')}. Your Mac goes to sleep at the end and stays offline until it is woken on the Mac.`;
});

// The result of the last run shows briefly under the tiles.
const notice = ref<{ text: string; tone: 'success' | 'warning' | 'danger' } | null>(null);
let timer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => a.lastRun.value,
  (r, old) => {
    if (!r || r.runId === old?.runId || !old) return;
    if (Date.now() - r.finishedAt > 30_000) return;
    const tone =
      r.status === 'succeeded' ? 'success' : r.status === 'failed' ? 'danger' : 'warning';
    const msg = r.message && r.status !== 'succeeded' ? ` · ${r.message}` : '';
    notice.value = { text: `${r.sceneName}: ${RUN_STATUS_TEXT[r.status]}${msg}`, tone };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (notice.value = null), r.status === 'succeeded' ? 3000 : 6000);
  },
);
onBeforeUnmount(() => timer && clearTimeout(timer));
const canCreate = computed(
  () => cap.value.reason !== 'UNAVAILABLE_ON_PHONE' && (cap.value.enabled || !c.ready.value),
);
// Offered until a scene called "Game Mode" exists. While the Mac is reachable it waits for the
// list, so the chip doesn't flash for someone who already has Game Mode.
const offerGameMode = computed(
  () => canCreate.value && (a.loaded.value || !c.ready.value) && !hasGameMode(a.scenes.value),
);
const gameSheet = ref(false);
const error = computed(
  () =>
    a.scenes.value.map((s) => c.errors[`scene:${s.id}`]).find(Boolean) ??
    c.errors['scene.cancel'] ??
    null,
);
</script>

<template>
  <section aria-labelledby="scenes-title">
    <div class="mb-2 flex items-center justify-between px-1">
      <h2
        id="scenes-title"
        class="text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase"
      >
        Scenes
      </h2>
      <NuxtLink
        :to="`${base}/automations`"
        class="mp-press-text -my-2 py-2 text-[15px] text-accent"
      >
        {{ a.scenes.value.length ? 'Edit' : 'Schedules' }}
      </NuxtLink>
    </div>
    <!-- One-tap scene buttons in a row that scrolls sideways, bleeding to the screen edges. -->
    <div
      class="-mx-5 snap-x snap-mandatory overflow-x-auto overscroll-x-contain scroll-px-5 px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <ul class="flex w-max gap-2.5" data-testid="scene-row">
        <li v-for="scene in a.scenes.value" :key="scene.id" class="snap-start">
          <button
            type="button"
            class="mp-press relative flex h-16 w-[152px] items-center gap-2.5 overflow-hidden rounded-2xl px-3 text-left transition-colors duration-200 disabled:opacity-40"
            :class="runningOf(scene.id) ? 'bg-accent text-on-accent' : 'bg-surface'"
            :disabled="!cap.enabled && !runningOf(scene.id)"
            :aria-label="runningOf(scene.id) ? `Stop ${scene.name}` : `Run ${scene.name}`"
            :aria-description="subtitle(scene)"
            @click="press(scene)"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-200"
              :class="runningOf(scene.id) ? 'bg-white/20' : 'bg-accent/15 text-accent'"
              aria-hidden="true"
            >
              <span
                v-if="c.pending[`scene:${scene.id}`]"
                class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
              />
              <MpIcon v-else :name="scene.icon" size="size-[18px]" />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-[15px] leading-tight font-semibold">
                {{ scene.name }}
              </span>
              <span
                class="block truncate text-[12px]"
                :class="runningOf(scene.id) ? 'text-on-accent/80' : 'text-text-3'"
              >
                {{
                  runningOf(scene.id)
                    ? `Step ${runningOf(scene.id)!.step} of ${runningOf(scene.id)!.of} · Stop`
                    : c.pending[`scene:${scene.id}`]
                      ? 'Starting…'
                      : sceneSummary(scene)
                }}
              </span>
            </span>
            <!-- Progress of a running scene: grows step by step (transform only). -->
            <span
              v-if="runningOf(scene.id)"
              class="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-white/70 transition-transform duration-300 motion-reduce:transition-none"
              :style="{
                transform: `scaleX(${runningOf(scene.id)!.step / Math.max(1, runningOf(scene.id)!.of)})`,
                transitionTimingFunction: 'var(--ease-out)',
              }"
              aria-hidden="true"
            />
          </button>
        </li>
        <li v-if="offerGameMode" class="snap-start">
          <button
            type="button"
            class="mp-press flex h-16 w-[152px] items-center gap-2.5 rounded-2xl border border-dashed border-border px-3 text-left text-accent disabled:opacity-40"
            :disabled="!cap.enabled"
            data-testid="add-game-mode"
            @click="gameSheet = true"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/15"
              aria-hidden="true"
            >
              <MpIcon name="gamepad" size="size-[18px]" />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-[15px] leading-tight font-semibold">
                Game Mode
              </span>
              <span class="block truncate text-[12px] text-text-3">Tap to add</span>
            </span>
          </button>
        </li>
        <li v-if="canCreate" class="snap-start">
          <NuxtLink
            :to="`${base}/scene`"
            class="mp-press flex h-16 items-center gap-2.5 rounded-2xl border border-dashed border-border px-4 text-accent"
            :class="a.scenes.value.length || offerGameMode ? '' : 'w-[calc(100vw-2.5rem)] max-w-md'"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/15"
              aria-hidden="true"
            >
              <MpIcon name="plus" size="size-[18px]" />
            </span>
            <span class="min-w-0">
              <span class="block text-[15px] leading-tight font-semibold">
                {{ a.scenes.value.length ? 'New scene' : 'Create a scene' }}
              </span>
              <span v-if="!a.scenes.value.length" class="block truncate text-[12px] text-text-3">
                Pause music, mute and lock in one tap
              </span>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </div>
    <p v-if="c.ready.value && !cap.enabled" class="mt-2 px-1 text-[13px] text-text-3">
      {{
        cap.reason === 'UNAVAILABLE_ON_PHONE'
          ? (a.loadError.value ?? cap.note)
          : cap.reason === 'VERSION_INCOMPATIBLE'
            ? 'Update MacPilot on the Mac to use scenes.'
            : cap.note
      }}
    </p>
    <MpCollapse :show="!!notice || !!error" gap="pt-3">
      <UiNotice :tone="notice?.tone ?? 'danger'">{{ notice?.text ?? error }}</UiNotice>
    </MpCollapse>
    <MpGameModeSheet :open="gameSheet" @close="gameSheet = false" @done="gameSheet = false" />
    <MpConfirmSheet
      :open="!!confirmFor"
      :title="`Run ${confirmFor?.name ?? 'scene'}?`"
      :message="confirmMessage"
      confirm-label="Run scene"
      icon="moon"
      :busy="!!confirmFor && c.pending[`scene:${confirmFor.id}`]"
      @confirm="confirmRun"
      @close="confirmFor = null"
    />
  </section>
</template>
