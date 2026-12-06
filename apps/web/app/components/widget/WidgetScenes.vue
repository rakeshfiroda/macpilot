<script setup lang="ts">
/**
 * Scenes: one tap runs a saved list of actions on the Mac. The tile shows what it does, then its
 * progress ("Step 2 of 4"); tapping a running scene stops it. Scenes that put the Mac to sleep
 * ask first and list their steps.
 */
import { needsConfirmation } from '@macpilot/protocol';
import { RUN_STATUS_TEXT, sceneSummary, stepText, type Scene } from '~/utils/automation';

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
    <div v-if="a.scenes.value.length" class="grid grid-cols-2 gap-3">
      <MpTile
        v-for="scene in a.scenes.value"
        :key="scene.id"
        :title="scene.name"
        :subtitle="subtitle(scene)"
        :on="!!runningOf(scene.id)"
        :pending="c.pending[`scene:${scene.id}`] || !!runningOf(scene.id)"
        :disabled="!cap.enabled"
        :note="cap.note"
        :label="runningOf(scene.id) ? `Stop ${scene.name}` : `Run ${scene.name}`"
        @press="press(scene)"
      >
        <template #icon><MpIcon :name="scene.icon" /></template>
      </MpTile>
    </div>
    <div v-else class="flex items-center gap-3 rounded-tile bg-surface p-4">
      <span
        class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-accent"
        aria-hidden="true"
      >
        <MpIcon name="sparkles" />
      </span>
      <p class="min-w-0 flex-1 text-[15px] leading-snug text-text-2">
        {{
          cap.reason === 'UNAVAILABLE_ON_PHONE'
            ? (a.loadError.value ?? cap.note)
            : cap.reason === 'VERSION_INCOMPATIBLE'
              ? 'Update MacPilot on the Mac to use scenes.'
              : 'One tap runs several actions, like pausing music, muting and locking.'
        }}
      </p>
      <NuxtLink
        v-if="cap.reason !== 'UNAVAILABLE_ON_PHONE' && (cap.enabled || !c.ready.value)"
        :to="`${base}/scene`"
        class="mp-press inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-[15px] font-semibold text-on-accent"
      >
        New
      </NuxtLink>
    </div>
    <MpCollapse :show="!!notice || !!error" gap="pt-3">
      <UiNotice :tone="notice?.tone ?? 'danger'">{{ notice?.text ?? error }}</UiNotice>
    </MpCollapse>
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
