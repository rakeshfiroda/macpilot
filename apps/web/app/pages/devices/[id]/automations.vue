<script setup lang="ts">
/**
 * Scenes, schedules and recent runs. Everything is stored on the Mac; this page lists the copy the
 * Mac last sent and edits it through signed commands.
 */
import { sceneRisk } from '@macpilot/protocol';
import {
  RUN_STATUS_TEXT,
  RUN_STATUS_TONE,
  hasGameMode,
  sceneSummary,
  triggerText,
  type ScheduleInfo,
} from '~/utils/automation';

const c = useDevice();
const a = useAutomation();
const route = useRoute();
const base = `/devices/${route.params.id}`;
const tabs = [
  { value: 'scenes', label: 'Scenes' },
  { value: 'schedules', label: 'Schedules' },
  { value: 'history', label: 'History' },
] as const;
type Tab = (typeof tabs)[number]['value'];
const tab = ref<Tab>(
  (['scenes', 'schedules', 'history'] as const).includes(route.query.tab as Tab)
    ? (route.query.tab as Tab)
    : 'scenes',
);
watch(tab, (t) => void navigateTo({ query: { tab: t } }, { replace: true }));

const cap = computed(() => a.cap.value);
const canEdit = computed(() => c.ready.value && cap.value.enabled);
const sceneName = (id: string) => a.sceneById(id)?.name ?? 'Deleted scene';
const when = (ms: number) => {
  const d = new Date(ms);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};
function scheduleLine(s: ScheduleInfo): string {
  if (s.needsApproval) return 'Needs approval on the Mac';
  if (!s.enabled) return 'Off';
  return s.nextRunAt ? `Next: ${when(s.nextRunAt)}` : 'On';
}
async function toggle(s: ScheduleInfo) {
  const { updatedAt: _u, nextRunAt: _n, needsApproval: _a, lastRun: _l, ...rest } = s;
  await a.saveSchedule({ ...rest, enabled: !s.enabled });
}
const offerGameMode = computed(
  () =>
    cap.value.reason !== 'UNAVAILABLE_ON_PHONE' &&
    (a.loaded.value || !c.ready.value) &&
    !hasGameMode(a.scenes.value),
);
const gameSheet = ref(false);
const error = computed(() => c.errors['automation.save'] ?? a.loadError.value);
const SOURCE_TEXT: Record<string, string> = {
  phone: 'From a phone',
  schedule: 'Scheduled',
  mac: 'From the Mac',
};
</script>

<template>
  <div class="flex flex-col gap-4">
    <NuxtLink
      :to="base"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Control
    </NuxtLink>
    <MpLargeTitle title="Automations">
      <NuxtLink
        v-if="tab !== 'history'"
        :to="tab === 'scenes' ? `${base}/scene` : `${base}/schedule`"
        :aria-disabled="!canEdit || undefined"
        :class="!canEdit ? 'pointer-events-none opacity-40' : ''"
        class="mp-press inline-flex h-9 items-center gap-1 rounded-full bg-accent px-4 text-[15px] font-semibold text-on-accent"
      >
        <MpIcon name="plus" size="size-4" /> New
      </NuxtLink>
    </MpLargeTitle>
    <MpSegmented v-model="tab" :options="tabs" label="Show" />

    <UiNotice v-if="cap.reason === 'VERSION_INCOMPATIBLE'" tone="info">
      Update MacPilot on the Mac to use scenes and schedules.
    </UiNotice>
    <UiNotice v-else-if="!c.ready.value && a.loaded.value" tone="info">
      Showing what your Mac last sent. Changes need the Mac online.
    </UiNotice>
    <MpCollapse :show="!!error">
      <UiNotice tone="danger">{{ error }}</UiNotice>
    </MpCollapse>

    <!-- Scenes -->
    <template v-if="tab === 'scenes'">
      <MpGroup v-if="a.scenes.value.length" footer="Scenes run on the Mac, one step after another.">
        <NuxtLink
          v-for="s in a.scenes.value"
          :key="s.id"
          :to="`${base}/scene?id=${s.id}`"
          class="mp-press-row flex min-h-14 items-center gap-3 px-4 py-2.5"
        >
          <span
            class="flex size-[34px] shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent"
            aria-hidden="true"
          >
            <MpIcon :name="s.icon" size="size-5" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[16px]">{{ s.name }}</span>
            <span class="block truncate text-[13px] text-text-2">
              {{ s.steps.length }} {{ s.steps.length === 1 ? 'step' : 'steps' }} ·
              {{ sceneSummary(s) }}
            </span>
          </span>
          <span
            v-if="sceneRisk(s) === 'high'"
            class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[12px] text-text-2"
            >Asks first</span
          >
          <MpIcon name="chevron" size="size-4 shrink-0 text-text-3" />
        </NuxtLink>
      </MpGroup>
      <div v-else-if="a.loaded.value || !c.ready.value" class="rounded-tile bg-surface p-5">
        <p class="text-[17px] font-semibold">No scenes yet</p>
        <p class="mt-1 text-[15px] text-text-2">
          A scene runs several actions with one tap, for example pause music, mute and lock.
        </p>
      </div>
      <div v-else class="h-24 animate-pulse rounded-tile bg-surface" aria-label="Loading" />
      <MpGroup
        v-if="offerGameMode"
        footer="Quits Chrome, Claude and VS Code, opens Steam and sets the volume to 90%. Game Mode Off undoes it."
      >
        <button
          type="button"
          class="mp-press-row flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left disabled:opacity-40"
          :disabled="!canEdit"
          @click="gameSheet = true"
        >
          <span
            class="flex size-[34px] shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"
            aria-hidden="true"
          >
            <MpIcon name="gamepad" size="size-5" />
          </span>
          <span class="min-w-0 flex-1 text-[16px] text-accent">Add Game Mode</span>
        </button>
      </MpGroup>
      <MpGameModeSheet :open="gameSheet" @close="gameSheet = false" @done="gameSheet = false" />
    </template>

    <!-- Schedules -->
    <template v-else-if="tab === 'schedules'">
      <UiNotice v-if="a.awaitingApproval.value" tone="warning">
        {{ a.awaitingApproval.value }}
        {{ a.awaitingApproval.value === 1 ? 'schedule needs' : 'schedules need' }} approval in
        MacPilot on the Mac before {{ a.awaitingApproval.value === 1 ? 'it runs' : 'they run' }}.
        Schedules that put the Mac to sleep must be approved there.
      </UiNotice>
      <MpGroup
        v-if="a.schedules.value.length"
        footer="Schedules run on the Mac, even when this phone is off. Times use the time zone shown when saved."
      >
        <div
          v-for="s in a.schedules.value"
          :key="s.id"
          class="flex min-h-14 items-center gap-3 px-4 py-2.5"
        >
          <NuxtLink
            :to="`${base}/schedule?id=${s.id}`"
            class="mp-press-row -my-2.5 -ml-4 flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4"
          >
            <span
              class="flex size-[34px] shrink-0 items-center justify-center rounded-lg bg-surface-2"
              aria-hidden="true"
            >
              <MpIcon :name="s.trigger.kind === 'time' ? 'clock' : 'bolt'" size="size-5" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[16px]">{{ s.name || sceneName(s.sceneId) }}</span>
              <span class="block truncate text-[13px] text-text-2">
                {{ triggerText(s.trigger, a.appName) }}
              </span>
              <span
                class="block truncate text-[13px]"
                :class="s.needsApproval ? 'text-warning' : 'text-text-3'"
                >{{ scheduleLine(s) }}</span
              >
            </span>
          </NuxtLink>
          <button
            role="switch"
            :aria-checked="s.enabled"
            :aria-label="`${s.name || sceneName(s.sceneId)} on`"
            class="shrink-0 disabled:opacity-40"
            :disabled="!canEdit || c.pending['automation.save']"
            @click="toggle(s)"
          >
            <MpToggle :on="s.enabled" />
          </button>
        </div>
      </MpGroup>
      <div v-else class="rounded-tile bg-surface p-5">
        <p class="text-[17px] font-semibold">No schedules yet</p>
        <p class="mt-1 text-[15px] text-text-2">
          {{
            a.scenes.value.length
              ? 'Run a scene at a time of day, or when something happens on the Mac, like the battery running low.'
              : 'Make a scene first, then choose when it runs.'
          }}
        </p>
      </div>
    </template>

    <!-- History -->
    <template v-else>
      <MpGroup
        v-if="a.runs.value.length"
        footer="Recent runs kept on the Mac: what ran and how it ended."
      >
        <div
          v-for="r in a.runs.value"
          :key="r.runId"
          class="flex min-h-14 items-center gap-3 px-4 py-2.5"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-[16px]">{{ r.sceneName }}</p>
            <p class="truncate text-[13px] text-text-2">
              <span
                :class="
                  RUN_STATUS_TONE[r.status] === 'success'
                    ? 'text-success'
                    : RUN_STATUS_TONE[r.status] === 'danger'
                      ? 'text-danger'
                      : RUN_STATUS_TONE[r.status] === 'warning'
                        ? 'text-warning'
                        : ''
                "
                >{{ RUN_STATUS_TEXT[r.status] }}</span
              >
              · {{ SOURCE_TEXT[r.source] ?? r.source
              }}<template v-if="r.message"> · {{ r.message }}</template>
            </p>
          </div>
          <span class="shrink-0 text-[13px] text-text-3 tabular-nums">{{
            when(r.finishedAt ?? r.startedAt)
          }}</span>
        </div>
      </MpGroup>
      <div v-else class="rounded-tile bg-surface p-5 text-[15px] text-text-2">No runs yet.</div>
    </template>
  </div>
</template>
