<script setup lang="ts">
/**
 * Command history. "This phone": every action sent from here (kept on this phone, last 100).
 * "All phones": audited actions (power, lock, apps, tabs) reported by any of the user's phones.
 */
import type { ActivityItem } from '~/stores/controller';
import { STATUS_TEXT, commandIcon, commandLabel, groupByDay } from '~/utils/history';

const c = useDevice();
const store = useControllerStore();
const deviceId = String(useRoute().params.id);
const tab = ref<'phone' | 'all'>('phone');

const all = ref<ActivityItem[] | null>(null);
const allError = ref<string | null>(null);
const loadingAll = ref(false);
async function loadAll() {
  loadingAll.value = true;
  allError.value = null;
  try {
    all.value = (await store.activity(deviceId)).items;
  } catch (e) {
    allError.value = e instanceof Error ? e.message : 'Could not load activity.';
  } finally {
    loadingAll.value = false;
  }
}
watch(tab, (t) => t === 'all' && !all.value && void loadAll());

const confirmClear = ref(false);
function clear() {
  c.clearHistory();
  confirmClear.value = false;
}
const tabs = [
  { value: 'phone', label: 'This phone' },
  { value: 'all', label: 'All phones' },
] as const;
const phoneGroups = computed(() => groupByDay(c.history.value, Date.now()));
const allGroups = computed(() =>
  groupByDay(
    (all.value ?? []).map((e) => ({ ...e, at: Date.parse(e.createdAt) })),
    Date.now(),
  ),
);
const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const tone = (status: string) =>
  status === 'succeeded' ? 'text-success' : status === 'cancelled' ? 'text-text-2' : 'text-danger';
</script>

<template>
  <div class="flex flex-col gap-4">
    <NuxtLink
      :to="`/devices/${deviceId}/settings`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Settings
    </NuxtLink>
    <MpLargeTitle title="Activity" />
    <MpSegmented v-model="tab" :options="tabs" label="Whose activity" />

    <template v-if="tab === 'phone'">
      <template v-if="c.history.value.length">
        <MpGroup v-for="g in phoneGroups" :key="g.label" :title="g.label">
          <div v-for="e in g.items" :key="e.id" class="flex items-center gap-3 px-4 py-2.5">
            <span
              class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-surface-2"
              aria-hidden="true"
            >
              <MpIcon :name="commandIcon(e.type)" size="size-[17px]" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[16px]">{{ commandLabel(e.type) }}</p>
              <p class="truncate text-[13px]">
                <span :class="tone(e.status)">{{ STATUS_TEXT[e.status] ?? e.status }}</span><span
                  v-if="e.ms !== undefined"
                  class="text-text-2"
                >
                  · {{ e.ms }} ms</span
                ><span v-if="e.error" class="text-text-2"> · {{ e.error.message }}</span>
              </p>
            </div>
            <span class="shrink-0 text-[13px] text-text-2 tabular-nums">{{ time(e.at) }}</span>
          </div>
        </MpGroup>
        <p class="px-4 text-[13px] leading-snug text-text-2">
          Only what was asked and how it ended is kept, on this phone (last 100). Never what was
          sent.
        </p>
        <UiButton variant="ghost" @click="confirmClear = true"
          >Clear history on this phone</UiButton
        >
      </template>
      <p v-else class="py-10 text-center text-[15px] text-text-2">
        Actions you send to this Mac from this phone will appear here.
      </p>
    </template>

    <template v-else>
      <div v-if="loadingAll && !all" class="flex flex-col gap-2" aria-busy="true">
        <div v-for="i in 5" :key="i" class="h-14 animate-pulse rounded-xl bg-surface" />
      </div>
      <UiNotice v-else-if="allError" tone="danger">{{ allError }}</UiNotice>
      <template v-else-if="all">
        <template v-if="all.length">
          <MpGroup v-for="g in allGroups" :key="g.label" :title="g.label">
            <div
              v-for="e in g.items"
              :key="e.commandId"
              class="flex items-center gap-3 px-4 py-2.5"
            >
              <span
                class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-surface-2"
                aria-hidden="true"
              >
                <MpIcon :name="commandIcon(e.type)" size="size-[17px]" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-[16px]">{{ commandLabel(e.type) }}</p>
                <p class="truncate text-[13px]">
                  <span :class="tone(e.status)">{{ STATUS_TEXT[e.status] ?? e.status }}</span><span
                    v-if="e.controllerName"
                    class="text-text-2"
                  >
                    · {{ e.controllerName }}</span
                  >
                </p>
              </div>
              <span class="shrink-0 text-[13px] text-text-2 tabular-nums">{{ time(e.at) }}</span>
            </div>
          </MpGroup>
          <p class="px-4 text-[13px] leading-snug text-text-2">
            Power, lock, app and tab actions from all your phones, as each phone reported them.
          </p>
        </template>
        <p v-else class="py-10 text-center text-[15px] text-text-2">No audited actions yet.</p>
        <UiButton variant="ghost" :loading="loadingAll" @click="loadAll">Refresh</UiButton>
      </template>
    </template>

    <MpConfirmSheet
      :open="confirmClear"
      title="Clear history on this phone?"
      message="This removes the list on this phone only. The account activity log is not affected."
      confirm-label="Clear History"
      icon="clock"
      destructive
      @confirm="clear"
      @close="confirmClear = false"
    />
  </div>
</template>
