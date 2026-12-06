<script setup lang="ts">
/**
 * Scene editor: name, icon and up to 12 steps that run one after another on the Mac. Steps can be
 * dragged by the grip (or moved with the arrow keys) and each opens its own settings. The Mac
 * checks the scene again when it is saved.
 */
import { needsConfirmation, sceneProblems } from '@macpilot/protocol';
import {
  SCENE_ICONS,
  SCENE_TEMPLATES,
  STEP_KINDS,
  newId,
  newStep,
  stepKind,
  stepText,
  type Scene,
  type StepKind,
} from '~/utils/automation';

const c = useDevice();
const a = useAutomation();
const route = useRoute();
const base = `/devices/${route.params.id}`;
const editingId = typeof route.query.id === 'string' ? route.query.id : null;

const blank = (): Scene => ({ id: newId(), name: '', icon: 'sparkles', steps: [] });
const draft = ref<Scene>(blank());
const saved = ref<string | null>(null); // JSON of the last saved version, to know what changed
const notFound = ref(false);
/** Stable keys for v-for while steps move. */
const keys = ref<string[]>([]);

function loadFrom(s: Scene | undefined) {
  if (!s) return;
  draft.value = structuredClone(toRaw(s));
  keys.value = s.steps.map(() => newId());
  saved.value = JSON.stringify(draft.value);
}
if (editingId) {
  const found = a.sceneById(editingId);
  if (found) loadFrom(found);
  else
    watch(
      () => a.sceneById(editingId),
      (s) => {
        if (s && !saved.value) loadFrom(s);
      },
    );
  watch(
    () => a.loaded.value && !a.loading.value && !a.sceneById(editingId),
    (gone) => (notFound.value = gone && !saved.value),
    { immediate: true },
  );
}
const isNew = computed(() => !editingId);
const dirty = computed(() => JSON.stringify(draft.value) !== saved.value);
const canEdit = computed(() => c.ready.value && a.cap.value.enabled);

function useTemplate(t: (typeof SCENE_TEMPLATES)[number]) {
  draft.value = { ...draft.value, name: t.name, icon: t.icon, steps: structuredClone(t.steps) };
  keys.value = t.steps.map(() => newId());
  open.value = null;
}

// ---- Steps ----------------------------------------------------------------------
const open = ref<number | null>(null);
const list = ref<HTMLElement | null>(null);
function commitMove(from: number, to: number) {
  draft.value.steps = moveItem(draft.value.steps, from, to);
  keys.value = moveItem(keys.value, from, to);
  if (open.value === from) open.value = to;
  else if (open.value !== null) {
    if (from < open.value && to >= open.value) open.value--;
    else if (from > open.value && to <= open.value) open.value++;
  }
}
const drag = useDragReorder(list, commitMove);
function remove(i: number) {
  draft.value.steps.splice(i, 1);
  keys.value.splice(i, 1);
  open.value = null;
}
function hasEditor(type: string) {
  const e = stepKind(type)?.editor;
  return !!e && e !== 'none';
}

const picker = ref(false);
const groups = computed(() => {
  const out = new Map<StepKind['group'], StepKind[]>();
  for (const k of STEP_KINDS) out.set(k.group, [...(out.get(k.group) ?? []), k]);
  return [...out.entries()];
});
function kindNote(k: StepKind): string | null {
  if (!k.capability || !c.ready.value) return null;
  const cp = c.cap(k.capability);
  return cp.enabled ? null : (cp.note ?? 'Not available on this Mac');
}
function add(k: StepKind) {
  draft.value.steps.push(newStep(k.type));
  keys.value.push(newId());
  picker.value = false;
  open.value = hasEditor(k.type) ? draft.value.steps.length - 1 : null;
}
const full = computed(() => draft.value.steps.length >= 12);

// ---- Checks and saving ----------------------------------------------------------
const problems = computed(() => {
  const out: string[] = [];
  if (!draft.value.name.trim()) out.push('Give the scene a name.');
  if (!draft.value.steps.length) out.push('Add at least one step.');
  draft.value.steps.forEach((s, i) => {
    const p = s.payload as Record<string, unknown>;
    const ed = stepKind(s.type)?.editor;
    if (
      (ed === 'app' && !p.bundleId) ||
      ((ed === 'outputDevice' || ed === 'inputDevice') && !p.deviceId)
    )
      out.push(`Step ${i + 1}: choose ${ed === 'app' ? 'an app' : 'a device'}.`);
    if (ed === 'url' && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(String(p.url ?? '')))
      out.push(`Step ${i + 1}: enter a full web address.`);
  });
  if (draft.value.steps.length)
    out.push(...sceneProblems({ ...draft.value, name: draft.value.name || 'x' }));
  return [...new Set(out)];
});
const showProblems = ref(false);
const saveError = computed(() => c.errors['automation.save'] ?? null);
async function save() {
  showProblems.value = true;
  if (problems.value.length || !canEdit.value) return;
  const scene = { ...draft.value, name: draft.value.name.trim() };
  const o = await a.saveScene(scene);
  if (o.status === 'succeeded') {
    saved.value = JSON.stringify(draft.value);
    if (isNew.value) await navigateTo(`${base}/automations`, { replace: true });
  }
}

// ---- Run and delete -------------------------------------------------------------
const running = computed(() =>
  a.running.value?.sceneId === draft.value.id ? a.running.value : null,
);
const confirmRun = ref(false);
async function run(confirmed = false) {
  if (running.value) return void a.cancel(running.value.runId);
  if (!confirmed && needsConfirmation(draft.value)) return void (confirmRun.value = true);
  await a.run(draft.value.id, confirmed);
  confirmRun.value = false;
}
const confirmDelete = ref(false);
const usedBy = computed(() => a.schedules.value.filter((s) => s.sceneId === draft.value.id).length);
async function del() {
  const o = await a.deleteScene(draft.value.id);
  confirmDelete.value = false;
  if (o.status === 'succeeded') await navigateTo(`${base}/automations`, { replace: true });
}
const runError = computed(
  () => c.errors[`scene:${draft.value.id}`] ?? c.errors['automation.delete'] ?? null,
);
const field =
  'block h-12 w-full rounded-xl bg-surface px-4 text-[17px] outline-none focus-visible:outline-2 focus-visible:outline-accent';
</script>

<template>
  <div class="flex flex-col gap-4 pb-6">
    <NuxtLink
      :to="`${base}/automations`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Automations
    </NuxtLink>
    <MpLargeTitle :title="isNew ? 'New Scene' : draft.name || 'Scene'" />

    <UiNotice v-if="notFound" tone="warning">This scene was deleted on another phone.</UiNotice>
    <UiNotice v-else-if="!c.ready.value" tone="info">
      Your Mac is offline. You can look, but saving needs the Mac online.
    </UiNotice>

    <template v-if="!notFound">
      <!-- Templates (new scenes, before any step is added) -->
      <section v-if="isNew && !draft.steps.length" aria-labelledby="tpl-title">
        <h2
          id="tpl-title"
          class="mb-2 px-1 text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase"
        >
          Start from
        </h2>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="t in SCENE_TEMPLATES"
            :key="t.name"
            type="button"
            class="mp-press flex flex-col items-start gap-2 rounded-tile bg-surface p-3 text-left"
            @click="useTemplate(t)"
          >
            <MpIcon :name="t.icon" size="size-5 text-accent" />
            <span class="text-[15px] font-medium">{{ t.name }}</span>
          </button>
        </div>
      </section>

      <div>
        <label
          for="scene-name"
          class="mb-1.5 block px-1 text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase"
        >
          Name
        </label>
        <input
          id="scene-name"
          v-model="draft.name"
          :class="field"
          maxlength="40"
          autocomplete="off"
          placeholder="Good Night"
          :aria-invalid="(showProblems && !draft.name.trim()) || undefined"
        />
      </div>

      <fieldset>
        <legend
          class="mb-1.5 px-1 text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase"
        >
          Icon
        </legend>
        <div
          class="grid grid-cols-6 gap-2 rounded-tile bg-surface p-3"
          role="radiogroup"
          aria-label="Icon"
        >
          <button
            v-for="i in SCENE_ICONS"
            :key="i"
            type="button"
            role="radio"
            :aria-checked="draft.icon === i"
            :aria-label="i"
            class="mp-press flex aspect-square items-center justify-center rounded-xl transition-colors duration-200"
            :class="draft.icon === i ? 'bg-accent text-on-accent' : 'bg-surface-2 text-text-2'"
            @click="draft.icon = i"
          >
            <MpIcon :name="i" size="size-5" />
          </button>
        </div>
      </fieldset>

      <section aria-labelledby="steps-title">
        <div class="mb-1.5 flex items-center justify-between px-1">
          <h2
            id="steps-title"
            class="text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase"
          >
            Steps
          </h2>
          <span class="text-[13px] text-text-3 tabular-nums">{{ draft.steps.length }} of 12</span>
        </div>
        <ol
          v-if="draft.steps.length"
          ref="list"
          class="divide-y divide-border/60 overflow-hidden rounded-tile bg-surface"
        >
          <li v-for="(s, i) in draft.steps" :key="keys[i]" class="relative bg-surface">
            <div class="flex min-h-14 items-center gap-2 pr-2">
              <button
                type="button"
                class="flex h-14 w-10 shrink-0 cursor-grab touch-none items-center justify-center text-text-3 active:cursor-grabbing"
                :aria-label="`Move step ${i + 1}, ${stepText(s, a.appName)}. Use arrow keys.`"
                @pointerdown="drag.down($event, i)"
                @touchstart.prevent
                @touchmove.prevent
                @pointermove="drag.move"
                @pointerup="drag.up"
                @pointercancel="drag.up"
                @keydown="drag.key($event, i, draft.steps.length)"
              >
                <MpIcon name="grip" size="size-5" />
              </button>
              <button
                type="button"
                class="mp-press-row -my-2 flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
                :aria-expanded="hasEditor(s.type) ? open === i : undefined"
                :disabled="!hasEditor(s.type)"
                @click="open = open === i ? null : i"
              >
                <span
                  class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-surface-2"
                  aria-hidden="true"
                >
                  <MpIcon :name="stepKind(s.type)?.icon ?? 'sparkles'" size="size-[18px]" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[16px]">{{ stepText(s, a.appName) }}</span>
                  <span v-if="s.continueOnError" class="block text-[13px] text-text-3">
                    Keeps going if it fails
                  </span>
                </span>
                <MpIcon
                  v-if="hasEditor(s.type)"
                  name="chevron-down"
                  size="size-4 shrink-0 text-text-3 transition-transform duration-200"
                  :class="open === i ? 'rotate-180' : ''"
                />
              </button>
              <button
                type="button"
                class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full text-text-3"
                :aria-label="`Remove step ${i + 1}`"
                @click="remove(i)"
              >
                <MpIcon name="x" size="size-5" />
              </button>
            </div>
            <MpCollapse :show="open === i">
              <div class="flex flex-col gap-3 px-4 pb-4">
                <MpStepEditor :step="s" :index="i" />
                <button
                  v-if="s.type !== 'automation.wait'"
                  type="button"
                  role="switch"
                  :aria-checked="!!s.continueOnError"
                  class="flex min-h-11 items-center justify-between gap-3 text-left text-[15px]"
                  @click="s.continueOnError = !s.continueOnError || undefined"
                >
                  Keep going if this step fails
                  <MpToggle :on="!!s.continueOnError" />
                </button>
              </div>
            </MpCollapse>
          </li>
        </ol>
        <button
          type="button"
          class="mp-press mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-tile bg-surface text-[16px] font-medium text-accent disabled:opacity-40"
          :disabled="full"
          @click="picker = true"
        >
          <MpIcon name="plus" size="size-5" /> {{ full ? '12 steps is the limit' : 'Add step' }}
        </button>
      </section>

      <MpCollapse :show="showProblems && problems.length > 0">
        <UiNotice tone="warning">
          <ul class="flex flex-col gap-0.5">
            <li v-for="p in problems" :key="p">{{ p }}</li>
          </ul>
        </UiNotice>
      </MpCollapse>
      <MpCollapse :show="!!saveError || !!runError">
        <UiNotice tone="danger">{{ saveError ?? runError }}</UiNotice>
      </MpCollapse>
      <p v-if="needsConfirmation(draft)" class="px-1 text-[13px] text-text-2">
        This scene puts the Mac to sleep, so phones ask before running it, and schedules that use it
        must be approved on the Mac.
      </p>

      <div class="flex flex-col gap-2">
        <UiButton
          :disabled="!canEdit || (!dirty && !isNew)"
          :loading="c.pending['automation.save']"
          @click="save"
        >
          {{ !dirty && !isNew ? 'Saved' : 'Save' }}
        </UiButton>
        <UiButton
          v-if="!isNew"
          variant="secondary"
          :disabled="!canEdit || (dirty && !running)"
          :loading="c.pending[`scene:${draft.id}`]"
          @click="run()"
        >
          {{
            running
              ? `Stop (step ${running.step} of ${running.of})`
              : dirty
                ? 'Save to run'
                : 'Run now'
          }}
        </UiButton>
        <UiButton
          v-if="!isNew"
          variant="ghost"
          class="text-danger"
          :disabled="!canEdit"
          @click="confirmDelete = true"
        >
          Delete scene
        </UiButton>
      </div>
    </template>

    <MpSheet :open="picker" title="Add step" @close="picker = false">
      <div class="flex flex-col gap-4">
        <MpGroup v-for="[g, kinds] in groups" :key="g" :title="g">
          <button
            v-for="k in kinds"
            :key="k.type"
            type="button"
            class="mp-press-row flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left disabled:opacity-40"
            :disabled="!!kindNote(k)"
            @click="add(k)"
          >
            <span
              class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-surface-2"
              aria-hidden="true"
            >
              <MpIcon :name="k.icon" size="size-[18px]" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[16px]">{{ k.title }}</span>
              <span v-if="kindNote(k)" class="block truncate text-[13px] text-text-3">{{
                kindNote(k)
              }}</span>
            </span>
          </button>
        </MpGroup>
      </div>
    </MpSheet>

    <MpConfirmSheet
      :open="confirmRun"
      :title="`Run ${draft.name}?`"
      :message="`${draft.steps.map((x) => stepText(x, a.appName)).join(', ')}. Your Mac goes to sleep at the end and stays offline until it is woken on the Mac.`"
      confirm-label="Run scene"
      icon="moon"
      :busy="c.pending[`scene:${draft.id}`]"
      @confirm="run(true)"
      @close="confirmRun = false"
    />
    <MpConfirmSheet
      :open="confirmDelete"
      :title="`Delete ${draft.name || 'scene'}?`"
      :message="
        usedBy
          ? `${usedBy} ${usedBy === 1 ? 'schedule uses' : 'schedules use'} this scene. Delete ${usedBy === 1 ? 'it' : 'them'} first.`
          : 'It is removed from your Mac. This cannot be undone.'
      "
      :confirm-label="usedBy ? 'OK' : 'Delete'"
      icon="trash"
      :destructive="!usedBy"
      :busy="c.pending['automation.delete']"
      @confirm="usedBy ? (confirmDelete = false) : del()"
      @close="confirmDelete = false"
    />
  </div>
</template>
