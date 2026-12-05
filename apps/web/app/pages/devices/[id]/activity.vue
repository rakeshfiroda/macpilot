<script setup lang="ts">
/**
 * Command history. "This phone": every action sent from here (kept on this phone, last 100).
 * "All phones": audited actions (power, lock, apps, tabs) reported by any of the user's phones.
 */
import type { ActivityItem } from '~/stores/controller';
import { STATUS_TEXT, commandLabel } from '~/utils/history';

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
const tone = (status: string) =>
  status === 'succeeded' ? 'text-success' : status === 'cancelled' ? 'text-text-2' : 'text-danger';
</script>

<template>
  <div class="flex flex-col gap-4">
    <NuxtLink
      :to="`/devices/${deviceId}/settings`"
      class="mp-press -mt-1 -ml-1 inline-flex min-h-11 items-center gap-1 self-start pr-2 text-[16px] text-accent"
    >
      <MpIcon name="chevron" class="rotate-180" /> Settings
    </NuxtLink>
    <h2 class="-mt-2 text-[22px] font-bold tracking-tight">Command History</h2>

    <div class="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1" role="tablist">
      <button
        v-for="t in [
          { id: 'phone', label: 'This phone' },
          { id: 'all', label: 'All phones' },
        ] as const"
        :key="t.id"
        role="tab"
        :aria-selected="tab === t.id"
        class="min-h-10 rounded-lg text-[15px] font-medium transition-[background-color,color] duration-200"
        :class="tab === t.id ? 'bg-surface-2 text-text' : 'text-text-2'"
        @click="tab = t.id"
      >
        {{ t.label }}
      </button>
    </div>

    <template v-if="tab === 'phone'">
      <MpGroup
        v-if="c.history.value.length"
        footer="Kept on this phone (last 100). Only the action and its result are saved, never what was sent."
      >
        <div
          v-for="e in c.history.value"
          :key="e.id"
          class="flex items-center justify-between gap-3 px-4 py-2.5"
        >
          <div class="min-w-0">
            <p class="truncate text-[16px]">{{ commandLabel(e.type) }}</p>
            <p class="truncate text-[13px] text-text-3">
              {{ when(e.at) }}<template v-if="e.ms !== undefined"> · {{ e.ms }} ms</template
              ><template v-if="e.error"> · {{ e.error.message }}</template>
            </p>
          </div>
          <span class="shrink-0 text-[14px]" :class="tone(e.status)">
            {{ STATUS_TEXT[e.status] ?? e.status }}
          </span>
        </div>
      </MpGroup>
      <p v-else class="py-10 text-center text-[15px] text-text-2">
        Actions you send to this Mac from this phone will appear here.
      </p>
      <UiButton v-if="c.history.value.length" variant="ghost" @click="confirmClear = true">
        Clear history on this phone
      </UiButton>
    </template>

    <template v-else>
      <div v-if="loadingAll && !all" class="flex flex-col gap-2" aria-busy="true">
        <div v-for="i in 5" :key="i" class="h-14 animate-pulse rounded-xl bg-surface" />
      </div>
      <UiNotice v-else-if="allError" tone="danger">{{ allError }}</UiNotice>
      <template v-else-if="all">
        <MpGroup
          v-if="all.length"
          footer="Power, lock, app and tab actions from all your phones, as each phone reported them."
        >
          <div
            v-for="e in all"
            :key="e.commandId"
            class="flex items-center justify-between gap-3 px-4 py-2.5"
          >
            <div class="min-w-0">
              <p class="truncate text-[16px]">{{ commandLabel(e.type) }}</p>
              <p class="truncate text-[13px] text-text-3">
                {{ when(Date.parse(e.createdAt)) }}
                <template v-if="e.controllerName"> · {{ e.controllerName }}</template>
              </p>
            </div>
            <span class="shrink-0 text-[14px]" :class="tone(e.status)">
              {{ STATUS_TEXT[e.status] ?? e.status }}
            </span>
          </div>
        </MpGroup>
        <p v-else class="py-10 text-center text-[15px] text-text-2">No audited actions yet.</p>
        <UiButton variant="ghost" :loading="loadingAll" @click="loadAll">Refresh</UiButton>
      </template>
    </template>

    <MpSheet
      :open="confirmClear"
      title="Clear history on this phone?"
      description="This removes the list on this phone only. The account activity log is not affected."
      @close="confirmClear = false"
    >
      <div class="flex flex-col gap-2">
        <UiButton variant="danger" @click="clear">Clear History</UiButton>
        <UiButton variant="secondary" data-autofocus @click="confirmClear = false">Cancel</UiButton>
      </div>
    </MpSheet>
  </div>
</template>
