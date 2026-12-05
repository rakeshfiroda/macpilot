<script setup lang="ts">
import { MAX_FAVORITE_APPS } from '~/utils/prefs';

const c = useDevice();
const { prefs, update } = usePrefs(String(useRoute().params.id));
const favIds = computed(() => new Set(prefs.value.favoriteApps.map((a) => a.bundleId)));
const favNote = ref<string | null>(null);
function toggleFavorite(app: { bundleId: string; name: string }) {
  favNote.value = null;
  if (favIds.value.has(app.bundleId)) {
    update((p) => ({
      ...p,
      favoriteApps: p.favoriteApps.filter((a) => a.bundleId !== app.bundleId),
    }));
    return;
  }
  if (prefs.value.favoriteApps.length >= MAX_FAVORITE_APPS) {
    favNote.value = `You can pin up to ${MAX_FAVORITE_APPS} apps. Remove one first.`;
    return;
  }
  update((p) => ({
    ...p,
    favoriteApps: [...p.favoriteApps, { bundleId: app.bundleId, name: app.name }],
  }));
}
const query = ref('');
const running = computed(() => c.state.value.apps?.running ?? []);
const runningIds = computed(() => new Set(running.value.map((a) => a.bundleId)));
const listCap = computed(() => c.cap('apps.list'));
const launchCap = computed(() => c.cap('apps.launch'));
const quitCap = computed(() => c.cap('apps.quit'));
const forceCap = computed(() => c.cap('apps.forceQuit'));

watch(
  () => c.ready.value && listCap.value.enabled,
  (ok) => ok && void c.loadInstalled(),
  { immediate: true },
);

const q = computed(() => query.value.trim().toLowerCase());
const filteredRunning = computed(() =>
  running.value.filter((a) => !q.value || a.name.toLowerCase().includes(q.value)),
);
const filteredInstalled = computed(() =>
  (c.installed.value ?? []).filter(
    (a) =>
      !runningIds.value.has(a.bundleId) && (!q.value || a.name.toLowerCase().includes(q.value)),
  ),
);

// Actions sheet for one running app.
const selected = ref<{ bundleId: string; name: string } | null>(null);
const confirmForce = ref(false);
const message = ref<string | null>(null);

async function open(app: { bundleId: string; name: string }) {
  const running = runningIds.value.has(app.bundleId);
  const o = await c.act(`app.${app.bundleId}`, running ? 'apps.activate' : 'apps.launch', {
    bundleId: app.bundleId,
  });
  if (o.status === 'succeeded') message.value = `${app.name} is in front on the Mac.`;
}
async function quit() {
  const app = selected.value!;
  const o = await c.act(`app.${app.bundleId}`, 'apps.quit', { bundleId: app.bundleId });
  selected.value = null;
  if (o.status === 'succeeded')
    message.value = `Asked ${app.name} to quit. It may ask to save documents on the Mac first.`;
}
async function forceQuit() {
  const app = selected.value!;
  const o = await c.act(`app.${app.bundleId}`, 'apps.forceQuit', { bundleId: app.bundleId });
  confirmForce.value = false;
  selected.value = null;
  if (o.status === 'succeeded') message.value = `${app.name} was force quit.`;
}
const lastError = computed(
  () => Object.entries(c.errors).find(([k, v]) => k.startsWith('app.') && v)?.[1] ?? null,
);
watch(lastError, (e) => e && (message.value = null));
</script>

<template>
  <div class="flex flex-col gap-4">
    <label class="relative block">
      <span class="sr-only">Search apps</span>
      <MpIcon name="search" size="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-text-3" />
      <input
        v-model="query"
        type="search"
        placeholder="Search apps"
        autocomplete="off"
        class="min-h-11 w-full rounded-xl bg-surface pl-10 pr-3 text-[16px] outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent"
      />
    </label>

    <Transition name="mp-fade">
      <UiNotice v-if="lastError" tone="danger">{{ lastError }}</UiNotice>
      <UiNotice v-else-if="favNote" tone="info">{{ favNote }}</UiNotice>
      <UiNotice v-else-if="message" tone="success">{{ message }}</UiNotice>
    </Transition>

    <p v-if="!c.ready.value" class="text-[14px] text-text-3">
      Apps appear when your Mac is connected.
    </p>

    <section v-if="filteredRunning.length">
      <h2 class="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-text-3">
        Running
      </h2>
      <ul class="overflow-hidden rounded-tile bg-surface">
        <li
          v-for="a in filteredRunning"
          :key="a.bundleId"
          class="border-b border-border/60 last:border-0"
        >
          <div class="flex items-center gap-3 px-3 py-2">
            <button
              class="mp-press flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50"
              :disabled="!launchCap.enabled || c.pending[`app.${a.bundleId}`]"
              :aria-label="`Switch to ${a.name}`"
              @click="open(a)"
            >
              <MpAppIcon :bundle-id="a.bundleId" :name="a.name" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[16px]">{{ a.name }}</span>
                <span class="block text-[13px]" :class="a.active ? 'text-accent' : 'text-text-3'">{{
                  a.active ? 'In front' : 'Running'
                }}</span>
              </span>
            </button>
            <button
              class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full"
              :class="favIds.has(a.bundleId) ? 'text-warning' : 'text-text-3'"
              :aria-pressed="favIds.has(a.bundleId)"
              :aria-label="
                favIds.has(a.bundleId)
                  ? `Remove ${a.name} from favorites`
                  : `Add ${a.name} to favorites`
              "
              @click="toggleFavorite(a)"
            >
              <MpIcon :name="favIds.has(a.bundleId) ? 'star-solid' : 'star'" size="size-5" />
            </button>
            <span
              v-if="c.pending[`app.${a.bundleId}`]"
              class="size-4 animate-spin rounded-full border-2 border-text-2 border-t-transparent"
              aria-label="Working"
            />
            <button
              v-else
              class="mp-press flex size-11 items-center justify-center rounded-full text-text-2 disabled:opacity-40"
              :disabled="!quitCap.enabled"
              :aria-label="`Options for ${a.name}`"
              @click="selected = a"
            >
              <MpIcon name="more" size="size-6" />
            </button>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="c.ready.value && listCap.enabled">
      <div class="mb-2 flex items-center justify-between px-1">
        <h2 class="text-[13px] font-semibold uppercase tracking-wide text-text-3">Applications</h2>
        <button
          class="text-[14px] text-accent disabled:opacity-40"
          :disabled="c.loadingApps.value"
          @click="c.loadInstalled(true)"
        >
          Refresh
        </button>
      </div>
      <div
        v-if="c.loadingApps.value && !c.installed.value"
        class="flex flex-col gap-2"
        aria-busy="true"
      >
        <div v-for="i in 6" :key="i" class="h-14 animate-pulse rounded-xl bg-surface" />
      </div>
      <UiNotice v-else-if="c.installedError.value" tone="danger">{{
        c.installedError.value
      }}</UiNotice>
      <ul v-else-if="filteredInstalled.length" class="overflow-hidden rounded-tile bg-surface">
        <li
          v-for="a in filteredInstalled"
          :key="a.bundleId"
          class="border-b border-border/60 last:border-0"
        >
          <div class="flex items-center gap-1 pr-1">
            <button
              class="mp-press flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left disabled:opacity-50"
              :disabled="!launchCap.enabled || c.pending[`app.${a.bundleId}`]"
              :aria-label="`Open ${a.name}`"
              @click="open(a)"
            >
              <MpAppIcon :bundle-id="a.bundleId" :name="a.name" />
              <span class="min-w-0 flex-1 truncate text-[16px]">{{ a.name }}</span>
              <span
                v-if="c.pending[`app.${a.bundleId}`]"
                class="size-4 animate-spin rounded-full border-2 border-text-2 border-t-transparent"
              />
              <span v-else class="text-[14px] text-accent">Open</span>
            </button>
            <button
              class="mp-press flex size-11 shrink-0 items-center justify-center rounded-full"
              :class="favIds.has(a.bundleId) ? 'text-warning' : 'text-text-3'"
              :aria-pressed="favIds.has(a.bundleId)"
              :aria-label="
                favIds.has(a.bundleId)
                  ? `Remove ${a.name} from favorites`
                  : `Add ${a.name} to favorites`
              "
              @click="toggleFavorite(a)"
            >
              <MpIcon :name="favIds.has(a.bundleId) ? 'star-solid' : 'star'" size="size-5" />
            </button>
          </div>
        </li>
      </ul>
      <p v-else-if="c.installed.value" class="px-1 text-[14px] text-text-3">No matching apps.</p>
    </section>

    <MpChromeTabs />

    <MpSheet
      :open="selected !== null && !confirmForce"
      :title="selected?.name ?? ''"
      @close="selected = null"
    >
      <div class="flex flex-col gap-2">
        <UiButton variant="secondary" data-autofocus @click="quit">Quit</UiButton>
        <UiButton variant="danger" :disabled="!forceCap.enabled" @click="confirmForce = true"
          >Force Quit…</UiButton
        >
        <UiButton variant="ghost" @click="selected = null">Cancel</UiButton>
      </div>
    </MpSheet>
    <MpSheet
      :open="confirmForce"
      :title="`Force quit ${selected?.name ?? ''}?`"
      description="Unsaved changes in this app will be lost. Use Quit first if you can."
      @close="confirmForce = false"
    >
      <div class="flex flex-col gap-2">
        <UiButton
          variant="danger"
          :loading="selected ? c.pending[`app.${selected.bundleId}`] : false"
          @click="forceQuit"
          >Force Quit</UiButton
        >
        <UiButton variant="secondary" data-autofocus @click="confirmForce = false">Cancel</UiButton>
      </div>
    </MpSheet>
  </div>
</template>
