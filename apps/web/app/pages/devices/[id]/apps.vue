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

const view = ref<'open' | 'all'>('open');
const views = [
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All apps' },
] as const;
const installedCount = computed(() => c.installed.value?.length ?? null);
const filteredAll = computed(() =>
  [...running.value, ...(c.installed.value ?? []).filter((a) => !runningIds.value.has(a.bundleId))]
    .filter((a) => !q.value || a.name.toLowerCase().includes(q.value))
    .sort((a, b) => a.name.localeCompare(b.name)),
);

// Long press on an icon opens its actions; a short tap brings it to the front.
let pressTimer: ReturnType<typeof setTimeout> | null = null;
let longPressed = false;
function pressStart(app: { bundleId: string; name: string }) {
  longPressed = false;
  pressTimer = setTimeout(() => {
    longPressed = true;
    navigator.vibrate?.(10);
    selected.value = app;
  }, 500);
}
function pressEnd() {
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = null;
}
function tap(app: { bundleId: string; name: string }) {
  if (longPressed) return void (longPressed = false);
  void open(app);
}

// Actions sheet for one app.
const selected = ref<{ bundleId: string; name: string } | null>(null);
const confirmForce = ref(false);
const confirmQuit = ref(false);
const selectedRunning = computed(
  () => !!selected.value && runningIds.value.has(selected.value.bundleId),
);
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
  confirmQuit.value = false;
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
    <MpLargeTitle
      title="Apps"
      :subtitle="
        c.ready.value
          ? `${running.length} open on the Mac`
          : 'Apps appear when your Mac is connected'
      "
    />
    <MpSegmented v-model="view" :options="views" label="Show apps" />

    <Transition name="mp-fade">
      <UiNotice v-if="lastError" tone="danger">{{ lastError }}</UiNotice>
      <UiNotice v-else-if="favNote" tone="info">{{ favNote }}</UiNotice>
      <UiNotice v-else-if="message" tone="success">{{ message }}</UiNotice>
    </Transition>

    <template v-if="view === 'open'">
      <ul v-if="running.length" class="grid grid-cols-4 gap-x-2 gap-y-4 pt-1">
        <li v-for="a in running" :key="a.bundleId">
          <button
            class="mp-press flex w-full flex-col items-center gap-1.5 select-none [-webkit-touch-callout:none] disabled:opacity-50"
            :disabled="!launchCap.enabled"
            :aria-label="`${a.name}${a.active ? ', in front' : ''}. Tap to bring to front; hold for options`"
            :aria-busy="c.pending[`app.${a.bundleId}`] || undefined"
            @pointerdown="pressStart(a)"
            @pointerup="pressEnd"
            @pointerleave="pressEnd"
            @pointercancel="pressEnd"
            @contextmenu.prevent="selected = a"
            @click="tap(a)"
          >
            <span class="relative">
              <MpAppIcon :bundle-id="a.bundleId" :name="a.name" large />
              <span
                v-if="c.pending[`app.${a.bundleId}`]"
                class="mp-ring -inset-1 rounded-[18px]"
                aria-hidden="true"
              />
              <span
                v-if="favIds.has(a.bundleId)"
                class="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-warning text-black"
                aria-hidden="true"
              >
                <MpIcon name="star-solid" size="size-3" />
              </span>
            </span>
            <span class="w-full truncate text-center text-[12px]">{{ a.name }}</span>
            <span
              class="size-1 rounded-full"
              :class="a.active ? 'bg-text' : 'bg-transparent'"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
      <p v-else-if="c.ready.value" class="px-1 text-[14px] text-text-2">No apps are open.</p>
      <p v-if="running.length" class="px-1 text-[13px] text-text-2">
        Tap to bring an app to the front. Hold for more.
      </p>
      <MpChromeTabs />
    </template>

    <template v-else>
      <label class="relative block">
        <span class="sr-only">Search apps</span>
        <MpIcon
          name="search"
          size="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-text-3"
        />
        <input
          v-model="query"
          type="search"
          :placeholder="installedCount ? `Search ${installedCount} apps` : 'Search apps'"
          autocomplete="off"
          class="min-h-11 w-full rounded-xl bg-surface pr-3 pl-10 text-[16px] outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent"
        />
      </label>
      <section v-if="c.ready.value && listCap.enabled">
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
        <ul v-else-if="filteredAll.length" class="overflow-hidden rounded-tile bg-surface">
          <li
            v-for="a in filteredAll"
            :key="a.bundleId"
            class="border-b border-border/60 last:border-0"
          >
            <div class="flex items-center gap-1 pr-1">
              <button
                class="mp-press-row flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left disabled:opacity-50"
                :disabled="!launchCap.enabled || c.pending[`app.${a.bundleId}`]"
                :aria-label="`Open ${a.name}`"
                @click="open(a)"
              >
                <MpAppIcon :bundle-id="a.bundleId" :name="a.name" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[16px]">{{ a.name }}</span>
                  <span v-if="runningIds.has(a.bundleId)" class="block text-[13px] text-text-2"
                    >Open</span
                  >
                </span>
                <span
                  v-if="c.pending[`app.${a.bundleId}`]"
                  class="size-4 animate-spin rounded-full border-2 border-text-2 border-t-transparent"
                />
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
        <button
          class="mp-press-text mt-3 w-full text-center text-[14px] text-accent disabled:opacity-40"
          :disabled="c.loadingApps.value"
          @click="c.loadInstalled(true)"
        >
          Refresh list
        </button>
      </section>
    </template>

    <MpSheet
      :open="selected !== null && !confirmForce && !confirmQuit"
      :title="selected?.name ?? ''"
      hide-header
      @close="selected = null"
    >
      <div v-if="selected" class="flex items-center gap-3 pb-4">
        <MpAppIcon :bundle-id="selected.bundleId" :name="selected.name" />
        <div class="min-w-0">
          <h2 class="truncate text-[18px] font-semibold">{{ selected.name }}</h2>
          <p class="text-[13px] text-text-2">
            {{ selectedRunning ? 'Open on the Mac' : 'Not open' }}
          </p>
        </div>
      </div>
      <div v-if="selected" class="overflow-hidden rounded-[14px] bg-surface-2">
        <button
          class="mp-press-row flex min-h-12 w-full items-center gap-3 px-4 text-left text-[16px] disabled:opacity-40"
          :disabled="!launchCap.enabled"
          data-autofocus
          @click="(open(selected), (selected = null))"
        >
          <MpIcon name="display" size="size-5 text-text-2" />
          {{ selectedRunning ? 'Bring to front' : 'Open' }}
        </button>
        <button
          class="mp-press-row flex min-h-12 w-full items-center gap-3 border-t border-border/60 px-4 text-left text-[16px]"
          @click="toggleFavorite(selected)"
        >
          <MpIcon
            :name="favIds.has(selected.bundleId) ? 'star-solid' : 'star'"
            size="size-5"
            :class="favIds.has(selected.bundleId) ? 'text-warning' : 'text-text-2'"
          />
          {{ favIds.has(selected.bundleId) ? 'Remove from Favorites' : 'Add to Favorites' }}
        </button>
        <template v-if="selectedRunning">
          <button
            class="mp-press-row flex min-h-12 w-full items-center gap-3 border-t border-border/60 px-4 text-left text-[16px] text-danger disabled:opacity-40"
            :disabled="!quitCap.enabled"
            @click="confirmQuit = true"
          >
            <MpIcon name="x" size="size-5" /> Quit
          </button>
          <button
            class="mp-press-row flex min-h-12 w-full items-center gap-3 border-t border-border/60 px-4 text-left text-[16px] text-danger disabled:opacity-40"
            :disabled="!forceCap.enabled"
            @click="confirmForce = true"
          >
            <MpIcon name="hand" size="size-5" /> Force Quit…
          </button>
        </template>
      </div>
      <UiButton class="mt-3" variant="secondary" @click="selected = null">Cancel</UiButton>
    </MpSheet>
    <MpConfirmSheet
      :open="confirmQuit"
      :title="`Quit ${selected?.name ?? ''}?`"
      message="The app closes on your Mac. It may ask to save documents on the Mac first."
      confirm-label="Quit"
      icon="x"
      destructive
      :busy="selected ? c.pending[`app.${selected.bundleId}`] : false"
      @confirm="quit"
      @close="confirmQuit = false"
    />
    <MpConfirmSheet
      :open="confirmForce"
      :title="`Force quit ${selected?.name ?? ''}?`"
      message="Unsaved changes in this app will be lost. Use Quit first if you can."
      confirm-label="Force Quit"
      icon="hand"
      destructive
      :busy="selected ? c.pending[`app.${selected.bundleId}`] : false"
      @confirm="forceQuit"
      @close="confirmForce = false"
    />
  </div>
</template>
