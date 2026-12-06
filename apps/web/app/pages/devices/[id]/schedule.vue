<script setup lang="ts">
/**
 * Schedule editor: which scene runs, and when: at a time of day (some days, or once on a date)
 * or when something happens on the Mac. Conditions narrow it down. The Mac keeps the schedule
 * and runs it even when this phone is off.
 */
import { sceneRisk } from '@macpilot/protocol';
import {
  daysText,
  newId,
  onceIn,
  phoneTimeZone,
  triggerText,
  type Schedule,
} from '~/utils/automation';

const c = useDevice();
const a = useAutomation();
const route = useRoute();
const base = `/devices/${route.params.id}`;
const editingId = typeof route.query.id === 'string' ? route.query.id : null;

const blank = (): Schedule => ({
  id: newId(),
  sceneId: a.scenes.value[0]?.id ?? '',
  enabled: true,
  trigger: { kind: 'time', at: '07:30', days: [1, 2, 3, 4, 5], timeZone: phoneTimeZone() },
  missed: 'skip',
  cooldownMinutes: 5,
});
const draft = ref<Schedule>(blank());
const saved = ref<string | null>(null);
const info = computed(() =>
  editingId ? a.schedules.value.find((s) => s.id === editingId) : undefined,
);
function loadFrom(s: NonNullable<typeof info.value>) {
  const {
    updatedAt: _u,
    nextRunAt: _n,
    needsApproval: _a,
    lastRun: _l,
    ...rest
  } = structuredClone(toRaw(s));
  draft.value = rest as Schedule;
  saved.value = JSON.stringify(cleanSchedule(draft.value));
}
if (editingId) {
  if (info.value) loadFrom(info.value);
  else watch(info, (s) => s && !saved.value && loadFrom(s));
} else {
  // Scenes may arrive after the page opens.
  watch(
    () => a.scenes.value[0]?.id,
    (id) => id && !draft.value.sceneId && (draft.value.sceneId = id),
  );
}
const isNew = !editingId;
const notFound = computed(
  () => !!editingId && a.loaded.value && !a.loading.value && !info.value && !saved.value,
);
const dirty = computed(() => JSON.stringify(cleanSchedule(draft.value)) !== saved.value);
const canEdit = computed(() => c.ready.value && a.cap.value.enabled);
const t = computed(() => draft.value.trigger);
const cond = computed(() => (draft.value.conditions ??= {}));

// ---- When ------------------------------------------------------------------------
type Mode = 'time' | 'event';
const mode = computed<Mode>({
  get: () => (t.value.kind === 'time' ? 'time' : 'event'),
  set: (m) => {
    draft.value.trigger =
      m === 'time'
        ? { kind: 'time', at: '07:30', days: [1, 2, 3, 4, 5], timeZone: phoneTimeZone() }
        : { kind: 'battery', batteryBelow: 20 };
  },
});
const EVENTS = [
  { value: 'battery', label: 'Battery drops below' },
  { value: 'charging', label: 'Charger plugged in or out' },
  { value: 'appLaunched', label: 'An app opens' },
  { value: 'appQuit', label: 'An app quits' },
  { value: 'wake', label: 'The Mac wakes' },
] as const;
function setEvent(kind: (typeof EVENTS)[number]['value']) {
  const tr: Schedule['trigger'] = { kind };
  if (kind === 'battery') tr.batteryBelow = 20;
  if (kind === 'charging') tr.charging = true;
  if (kind === 'appLaunched' || kind === 'appQuit') tr.bundleId = '';
  draft.value.trigger = tr;
}
const repeat = computed<'days' | 'once'>({
  get: () => (t.value.date ? 'once' : 'days'),
  set: (v) => {
    if (v === 'once') {
      const d = new Date(Date.now() + 86_400_000);
      t.value.date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      delete t.value.days;
    } else {
      delete t.value.date;
      t.value.days = [0, 1, 2, 3, 4, 5, 6];
    }
  },
});
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function toggleDay(d: number) {
  const cur = new Set(t.value.days ?? [0, 1, 2, 3, 4, 5, 6]);
  if (cur.has(d)) cur.delete(d);
  else cur.add(d);
  t.value.days = [...cur].sort();
}
const dayOn = (d: number) => (t.value.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(d);

// Apps for app triggers and the "only while app is open" condition.
onMounted(() => void c.loadInstalled());
const apps = computed(() => c.installed.value ?? []);

// ---- Conditions ------------------------------------------------------------------
const windowOn = computed({
  get: () => !!(cond.value.betweenStart && cond.value.betweenEnd),
  set: (on) => {
    if (on) {
      cond.value.betweenStart = '22:00';
      cond.value.betweenEnd = '07:00';
    } else {
      delete cond.value.betweenStart;
      delete cond.value.betweenEnd;
    }
  },
});
const MIN_BATTERY = [0, 20, 50] as const;
const COOLDOWN = [
  { value: 5, label: '5 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 1440, label: '1 day' },
] as const;

// ---- Checks and saving -----------------------------------------------------------
const scene = computed(() => a.sceneById(draft.value.sceneId));
const highRisk = computed(() => !!scene.value && sceneRisk(scene.value) === 'high');
const problems = computed(() => {
  const out: string[] = [];
  if (!scene.value) out.push('Choose a scene.');
  const tr = t.value;
  if (tr.kind === 'time') {
    if (!tr.at) out.push('Choose a time.');
    if (!tr.date && (tr.days?.length ?? 7) === 0) out.push('Choose at least one day.');
    if (tr.date && tr.at && new Date(`${tr.date}T${tr.at}`).getTime() < Date.now())
      out.push('That date and time has passed.');
  }
  if ((tr.kind === 'appLaunched' || tr.kind === 'appQuit') && !tr.bundleId)
    out.push('Choose an app.');
  return out;
});
const showProblems = ref(false);
const saveError = computed(() => c.errors['automation.save'] ?? null);
async function save() {
  showProblems.value = true;
  if (problems.value.length || !canEdit.value) return;
  if (t.value.kind === 'time') t.value.timeZone ??= phoneTimeZone();
  const o = await a.saveSchedule(draft.value);
  if (o.status === 'succeeded')
    await navigateTo(`${base}/automations?tab=schedules`, { replace: true });
}
const confirmDelete = ref(false);
async function del() {
  const o = await a.deleteSchedule(draft.value.id);
  confirmDelete.value = false;
  if (o.status === 'succeeded')
    await navigateTo(`${base}/automations?tab=schedules`, { replace: true });
}
const summary = computed(() => (problems.value.length ? null : triggerText(t.value, a.appName)));
const field =
  'block h-12 w-full rounded-xl bg-surface-2 px-3 text-[16px] outline-none focus-visible:outline-2 focus-visible:outline-accent';
// Quick "once, N minutes from now" (sets the date and time; the Mac runs it on the minute).
const SOON = [2, 5, 15, 60] as const;
const soonPicked = ref<{ minutes: number; at: string; date: string } | null>(null);
function runIn(minutes: number) {
  const { date, at } = onceIn(minutes);
  draft.value.trigger = { kind: 'time', at, date, timeZone: phoneTimeZone() };
  soonPicked.value = { minutes, at, date };
}
// The highlight goes once the time or date is edited by hand.
watch(
  () => [t.value.at, t.value.date],
  () => {
    const p = soonPicked.value;
    if (p && (t.value.at !== p.at || t.value.date !== p.date)) soonPicked.value = null;
  },
);
const chip = (on: boolean) => (on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-text-2');
</script>

<template>
  <div class="flex flex-col gap-4 pb-6">
    <NuxtLink
      :to="`${base}/automations?tab=schedules`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Automations
    </NuxtLink>
    <MpLargeTitle :title="isNew ? 'New Schedule' : 'Schedule'" :subtitle="summary" />

    <UiNotice v-if="notFound" tone="warning">This schedule was deleted on another phone.</UiNotice>
    <UiNotice v-else-if="!c.ready.value" tone="info">
      Your Mac is offline. You can look, but saving needs the Mac online.
    </UiNotice>
    <UiNotice v-else-if="info?.needsApproval" tone="warning">
      Waiting for approval in MacPilot on the Mac. It will not run until then.
    </UiNotice>

    <template v-if="!notFound">
      <UiNotice v-if="!a.scenes.value.length" tone="info">
        Make a scene first.
        <NuxtLink :to="`${base}/scene`" class="font-semibold text-accent">New scene</NuxtLink>
      </UiNotice>

      <MpGroup title="Run">
        <div class="px-4 py-3">
          <label for="sch-scene" class="sr-only">Scene</label>
          <select id="sch-scene" v-model="draft.sceneId" :class="field">
            <option value="" disabled>Choose a scene</option>
            <option v-for="s in a.scenes.value" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </div>
      </MpGroup>
      <p v-if="highRisk" class="-mt-2 px-1 text-[13px] text-warning">
        This scene puts the Mac to sleep. After saving, approve the schedule in MacPilot on the Mac.
        Any later change needs approval again.
      </p>

      <section class="flex flex-col gap-3 rounded-tile bg-surface p-4" aria-labelledby="when-title">
        <h2 id="when-title" class="text-[17px] font-semibold">When</h2>
        <MpSegmented
          v-model="mode"
          label="Trigger"
          :options="[
            { value: 'time', label: 'At a time' },
            { value: 'event', label: 'When something happens' },
          ]"
        />

        <template v-if="t.kind === 'time'">
          <div class="flex flex-col gap-2">
            <span id="soon-label" class="text-[13px] text-text-2">Run once, starting from now</span>
            <div class="grid grid-cols-4 gap-1.5" role="group" aria-labelledby="soon-label">
              <button
                v-for="m in SOON"
                :key="m"
                type="button"
                class="mp-press h-11 rounded-xl text-[15px] font-semibold tabular-nums transition-colors duration-200"
                :class="chip(soonPicked?.minutes === m)"
                :aria-pressed="soonPicked?.minutes === m"
                @click="runIn(m)"
              >
                {{ m === 60 ? 'In 1 h' : `In ${m} min` }}
              </button>
            </div>
          </div>
          <div class="flex items-center justify-between gap-3">
            <label for="sch-time" class="text-[16px]">Time</label>
            <input
              id="sch-time"
              v-model="t.at"
              type="time"
              required
              class="h-11 rounded-xl bg-surface-2 px-3 text-[17px] tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-accent"
            />
          </div>
          <MpSegmented
            v-model="repeat"
            label="Repeat"
            :options="[
              { value: 'days', label: 'Repeat' },
              { value: 'once', label: 'Once' },
            ]"
          />
          <div v-if="repeat === 'days'" class="flex flex-col gap-2">
            <div class="flex justify-between" role="group" aria-label="Days">
              <button
                v-for="(d, i) in DAYS"
                :key="i"
                type="button"
                :aria-pressed="dayOn(i)"
                :aria-label="DAY_NAMES[i]"
                class="mp-press flex size-11 items-center justify-center rounded-full text-[15px] font-semibold transition-colors duration-200"
                :class="chip(dayOn(i))"
                @click="toggleDay(i)"
              >
                {{ d }}
              </button>
            </div>
            <p class="text-[13px] text-text-2">{{ daysText(t.days) }}</p>
          </div>
          <div v-else class="flex items-center justify-between gap-3">
            <label for="sch-date" class="text-[16px]">Date</label>
            <input
              id="sch-date"
              v-model="t.date"
              type="date"
              class="h-11 rounded-xl bg-surface-2 px-3 text-[17px] outline-none focus-visible:outline-2 focus-visible:outline-accent"
            />
          </div>
          <p class="text-[13px] text-text-3">Time zone: {{ t.timeZone ?? phoneTimeZone() }}</p>
        </template>

        <template v-else>
          <label for="sch-event" class="sr-only">Event</label>
          <select
            id="sch-event"
            :value="t.kind"
            :class="field"
            @change="setEvent(($event.target as HTMLSelectElement).value as never)"
          >
            <option v-for="e in EVENTS" :key="e.value" :value="e.value">{{ e.label }}</option>
          </select>
          <div v-if="t.kind === 'battery'" class="flex items-center justify-between">
            <span class="text-[16px]">Below</span>
            <div class="flex gap-1" role="radiogroup" aria-label="Battery level">
              <button
                v-for="p in [10, 20, 30, 50]"
                :key="p"
                type="button"
                role="radio"
                :aria-checked="t.batteryBelow === p"
                class="mp-press min-h-10 rounded-full px-3 text-[15px] tabular-nums transition-colors duration-200"
                :class="chip(t.batteryBelow === p)"
                @click="t.batteryBelow = p"
              >
                {{ p }}%
              </button>
            </div>
          </div>
          <MpSegmented
            v-if="t.kind === 'charging'"
            :model-value="t.charging ? 'in' : 'out'"
            label="Charger"
            :options="[
              { value: 'in', label: 'Plugged in' },
              { value: 'out', label: 'Unplugged' },
            ]"
            @update:model-value="t.charging = $event === 'in'"
          />
          <template v-if="t.kind === 'appLaunched' || t.kind === 'appQuit'">
            <label for="sch-app" class="sr-only">App</label>
            <select id="sch-app" v-model="t.bundleId" :class="field">
              <option value="" disabled>
                {{ c.installed.value ? 'Choose an app' : 'Loading apps…' }}
              </option>
              <option v-for="ap in apps" :key="ap.bundleId" :value="ap.bundleId">
                {{ ap.name }}
              </option>
            </select>
          </template>
        </template>
      </section>

      <MpGroup
        title="Only if"
        footer="If these are not met when it is due, the run is skipped and shows in History."
      >
        <button
          type="button"
          role="switch"
          :aria-checked="!!cond.onlyWhileCharging"
          class="mp-press-row flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-[16px]"
          @click="cond.onlyWhileCharging = !cond.onlyWhileCharging || undefined"
        >
          The Mac is charging
          <MpToggle :on="!!cond.onlyWhileCharging" />
        </button>
        <div class="flex min-h-12 items-center justify-between gap-3 px-4 text-[16px]">
          <span id="minb-label">Battery at least</span>
          <div role="radiogroup" aria-labelledby="minb-label" class="flex gap-1">
            <button
              v-for="m in MIN_BATTERY"
              :key="m"
              type="button"
              role="radio"
              :aria-checked="(cond.minBattery ?? 0) === m"
              class="mp-press min-h-9 rounded-full px-3 text-[14px] tabular-nums transition-colors duration-200"
              :class="chip((cond.minBattery ?? 0) === m)"
              @click="m ? (cond.minBattery = m) : delete cond.minBattery"
            >
              {{ m ? `${m}%` : 'Any' }}
            </button>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="windowOn"
          class="mp-press-row flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-[16px]"
          @click="windowOn = !windowOn"
        >
          Between certain hours
          <MpToggle :on="windowOn" />
        </button>
        <div v-if="windowOn" class="flex min-h-12 items-center gap-2 px-4 text-[16px]">
          <label for="win-start" class="sr-only">From</label>
          <input
            id="win-start"
            v-model="cond.betweenStart"
            type="time"
            class="h-10 flex-1 rounded-xl bg-surface-2 px-2 tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-accent"
          />
          <span class="text-text-2">to</span>
          <label for="win-end" class="sr-only">Until</label>
          <input
            id="win-end"
            v-model="cond.betweenEnd"
            type="time"
            class="h-10 flex-1 rounded-xl bg-surface-2 px-2 tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>
        <div class="flex min-h-12 items-center justify-between gap-3 px-4 text-[16px]">
          <span id="media-label">Music</span>
          <div role="radiogroup" aria-labelledby="media-label" class="flex gap-1">
            <button
              v-for="o in [
                { v: undefined, l: 'Any' },
                { v: true, l: 'Playing' },
                { v: false, l: 'Not playing' },
              ]"
              :key="o.l"
              type="button"
              role="radio"
              :aria-checked="cond.mediaPlaying === o.v"
              class="mp-press min-h-9 rounded-full px-3 text-[14px] transition-colors duration-200"
              :class="chip(cond.mediaPlaying === o.v)"
              @click="o.v === undefined ? delete cond.mediaPlaying : (cond.mediaPlaying = o.v)"
            >
              {{ o.l }}
            </button>
          </div>
        </div>
      </MpGroup>

      <MpGroup title="Options">
        <div
          v-if="t.kind === 'time'"
          class="flex min-h-12 items-center justify-between gap-3 px-4 text-[16px]"
        >
          <span id="missed-label">If missed (asleep)</span>
          <div role="radiogroup" aria-labelledby="missed-label" class="flex gap-1">
            <button
              v-for="o in [
                { v: 'skip', l: 'Skip' },
                { v: 'runOnWake', l: 'Run on wake' },
              ] as const"
              :key="o.v"
              type="button"
              role="radio"
              :aria-checked="draft.missed === o.v"
              class="mp-press min-h-9 rounded-full px-3 text-[14px] transition-colors duration-200"
              :class="chip(draft.missed === o.v)"
              @click="draft.missed = o.v"
            >
              {{ o.l }}
            </button>
          </div>
        </div>
        <div v-else class="flex min-h-12 items-center justify-between gap-3 px-4 text-[16px]">
          <span id="cool-label">At most once every</span>
          <select
            id="cool"
            v-model.number="draft.cooldownMinutes"
            aria-labelledby="cool-label"
            class="h-10 rounded-xl bg-surface-2 px-2 text-[16px] outline-none focus-visible:outline-2 focus-visible:outline-accent"
          >
            <option v-for="o in COOLDOWN" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="draft.enabled"
          class="mp-press-row flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-[16px]"
          @click="draft.enabled = !draft.enabled"
        >
          On
          <MpToggle :on="draft.enabled" />
        </button>
      </MpGroup>

      <MpCollapse :show="showProblems && problems.length > 0">
        <UiNotice tone="warning">
          <ul class="flex flex-col gap-0.5">
            <li v-for="p in problems" :key="p">{{ p }}</li>
          </ul>
        </UiNotice>
      </MpCollapse>
      <MpCollapse :show="!!saveError">
        <UiNotice tone="danger">{{ saveError }}</UiNotice>
      </MpCollapse>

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
          variant="ghost"
          class="text-danger"
          :disabled="!canEdit"
          @click="confirmDelete = true"
        >
          Delete schedule
        </UiButton>
      </div>
    </template>

    <MpConfirmSheet
      :open="confirmDelete"
      title="Delete this schedule?"
      message="The scene stays; it just stops running on its own."
      confirm-label="Delete"
      icon="trash"
      destructive
      :busy="c.pending['automation.delete']"
      @confirm="del"
      @close="confirmDelete = false"
    />
  </div>
</template>
