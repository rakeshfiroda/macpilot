<script setup lang="ts">
/** Chrome tabs on the Mac: switch, reload, close (with confirmation) and open a link. */
type Tab = {
  tabId: number;
  windowId: number;
  title: string;
  host: string;
  active: boolean;
  audible: boolean;
  media: boolean;
};

const c = useDevice();
const cap = computed(() => c.cap('browser.tabs'));
const tabs = ref<Tab[] | null>(null);
const loading = ref(false);
const loadError = ref<string | null>(null);
const message = ref<string | null>(null);

async function load() {
  if (loading.value || !cap.value.enabled) return;
  loading.value = true;
  loadError.value = null;
  const o = await c.request('browser.listTabs', {});
  loading.value = false;
  if (o.status === 'succeeded') tabs.value = (o.result?.tabs as Tab[] | undefined) ?? [];
  else loadError.value = failureMessage(o);
}
watch(
  () => c.ready.value && cap.value.enabled,
  (ok) => ok && void load(),
  { immediate: true },
);

// One tab's actions.
const selected = ref<Tab | null>(null);
const confirmClose = ref<Tab[] | null>(null);

async function activate(t: Tab) {
  const o = await c.act(`tab.${t.tabId}`, 'browser.activateTab', { tabId: t.tabId });
  selected.value = null;
  if (o.status === 'succeeded') {
    message.value = `“${t.title}” is in front on the Mac.`;
    void load();
  }
}
async function reload(t: Tab) {
  const o = await c.act(`tab.${t.tabId}`, 'browser.reloadTab', { tabId: t.tabId });
  selected.value = null;
  if (o.status === 'succeeded') message.value = `Reloaded “${t.title}”.`;
}

// Multi-select close.
const selecting = ref(false);
const picked = ref(new Set<number>());
function togglePick(id: number) {
  const next = new Set(picked.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  picked.value = next;
}
function endSelect() {
  selecting.value = false;
  picked.value = new Set();
}
async function closeTabs() {
  const ids = (confirmClose.value ?? []).slice(0, 50).map((t) => t.tabId);
  const [first, ...rest] = ids;
  if (first === undefined) return;
  const o = await c.act('tabs.close', 'browser.closeTabs', {
    tabIds: [first, ...rest],
  });
  confirmClose.value = null;
  selected.value = null;
  if (o.status === 'succeeded') {
    const n = Number(o.result?.closed ?? 0);
    message.value = n === 1 ? 'Closed 1 tab.' : `Closed ${n} tabs.`;
    endSelect();
    void load();
  }
}

// Open a link.
const url = ref('');
const urlValid = computed(
  () => /^https?:\/\/\S+$/i.test(url.value.trim()) && url.value.trim().length <= 2048,
);
async function openUrl() {
  const u = url.value.trim();
  if (!urlValid.value) return;
  const o = await c.act('tabs.open', 'browser.openTab', { url: u });
  if (o.status === 'succeeded') {
    url.value = '';
    message.value = 'Opened in Chrome on the Mac.';
    void load();
  }
}

const error = computed(
  () =>
    c.errors['tabs.close'] ??
    c.errors['tabs.open'] ??
    Object.entries(c.errors).find(([k, v]) => k.startsWith('tab.') && v)?.[1] ??
    null,
);
watch(error, (e) => e && (message.value = null));
</script>

<template>
  <section aria-label="Chrome tabs">
    <div class="mb-2 flex items-center justify-between px-1">
      <h2 class="text-[13px] font-semibold uppercase tracking-wide text-text-3">Chrome tabs</h2>
      <div v-if="cap.enabled && tabs?.length" class="flex gap-4">
        <button
          v-if="!selecting"
          class="mp-press-text text-[14px] text-accent disabled:opacity-40"
          :disabled="loading"
          @click="load"
        >
          Refresh
        </button>
        <button
          class="mp-press-text text-[14px] text-accent"
          @click="selecting ? endSelect() : (selecting = true)"
        >
          {{ selecting ? 'Done' : 'Select' }}
        </button>
      </div>
    </div>

    <p v-if="!cap.enabled" class="px-1 text-[14px] text-text-3">
      {{ cap.note ?? 'Chrome tabs appear when your Mac is connected.' }}
    </p>
    <template v-else>
      <Transition name="mp-fade">
        <UiNotice v-if="error" tone="danger" class="mb-3">{{ error }}</UiNotice>
        <UiNotice v-else-if="message" tone="success" class="mb-3">{{ message }}</UiNotice>
      </Transition>

      <div v-if="loading && !tabs" class="flex flex-col gap-2" aria-busy="true">
        <div v-for="i in 4" :key="i" class="h-14 animate-pulse rounded-xl bg-surface" />
      </div>
      <UiNotice v-else-if="loadError" tone="danger">{{ loadError }}</UiNotice>
      <p v-else-if="tabs && !tabs.length" class="px-1 text-[14px] text-text-3">No tabs open.</p>
      <ul v-else-if="tabs" class="overflow-hidden rounded-tile bg-surface">
        <li v-for="t in tabs" :key="t.tabId" class="border-b border-border/60 last:border-0">
          <div class="flex items-center gap-3 px-3 py-2">
            <button
              class="mp-press flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50"
              :disabled="c.pending[`tab.${t.tabId}`]"
              :aria-label="selecting ? `Select ${t.title}` : `Show ${t.title} on the Mac`"
              :aria-pressed="selecting ? picked.has(t.tabId) : undefined"
              @click="selecting ? togglePick(t.tabId) : activate(t)"
            >
              <span
                v-if="selecting"
                class="flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors"
                :class="
                  picked.has(t.tabId) ? 'border-accent bg-accent text-on-accent' : 'border-text-3'
                "
                aria-hidden="true"
              >
                <MpIcon v-if="picked.has(t.tabId)" name="check" size="size-3.5" />
              </span>
              <span
                class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2"
                :class="t.media ? 'text-accent' : 'text-text-2'"
              >
                <MpIcon :name="t.media ? 'music' : 'globe'" size="size-5" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[16px]">{{
                  t.title || t.host || 'Untitled'
                }}</span>
                <span class="flex items-center gap-1.5 text-[13px] text-text-3">
                  <span class="truncate">{{ t.host || 'Chrome page' }}</span>
                  <MpIcon v-if="t.audible" name="speaker" size="size-3.5 shrink-0" />
                  <span v-if="t.active" class="shrink-0 text-accent">· Open</span>
                </span>
              </span>
            </button>
            <span
              v-if="c.pending[`tab.${t.tabId}`]"
              class="size-4 animate-spin rounded-full border-2 border-text-2 border-t-transparent"
              aria-label="Working"
            />
            <button
              v-else-if="!selecting"
              class="mp-press flex size-11 items-center justify-center rounded-full text-text-2"
              :aria-label="`Options for ${t.title}`"
              @click="selected = t"
            >
              <MpIcon name="more" size="size-6" />
            </button>
          </div>
        </li>
      </ul>

      <Transition name="mp-fade">
        <UiButton
          v-if="selecting"
          variant="danger"
          class="mt-3 w-full"
          :disabled="picked.size === 0"
          @click="confirmClose = (tabs ?? []).filter((t) => picked.has(t.tabId))"
        >
          {{
            picked.size
              ? `Close ${picked.size} ${picked.size === 1 ? 'tab' : 'tabs'}…`
              : 'Choose tabs to close'
          }}
        </UiButton>
      </Transition>

      <form class="mt-3 flex gap-2" @submit.prevent="openUrl">
        <label class="relative block flex-1">
          <span class="sr-only">Link to open in Chrome on the Mac</span>
          <MpIcon
            name="globe"
            size="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-text-3"
          />
          <input
            v-model="url"
            type="url"
            inputmode="url"
            enterkeyhint="go"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://"
            class="min-h-11 w-full rounded-xl bg-surface pl-10 pr-3 text-[16px] outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent"
          />
        </label>
        <button
          type="submit"
          class="mp-press min-h-11 shrink-0 rounded-xl bg-surface-2 px-4 text-[16px] font-semibold disabled:opacity-40"
          :disabled="!urlValid || c.pending['tabs.open']"
        >
          {{ c.pending['tabs.open'] ? 'Opening…' : 'Open' }}
        </button>
      </form>
    </template>

    <MpSheet
      :open="selected !== null && confirmClose === null"
      :title="selected?.title ?? ''"
      :description="selected?.host"
      @close="selected = null"
    >
      <div class="flex flex-col gap-2">
        <UiButton variant="secondary" data-autofocus @click="selected && activate(selected)"
          >Show on Mac</UiButton
        >
        <UiButton variant="secondary" @click="selected && reload(selected)">Reload</UiButton>
        <UiButton variant="danger" @click="confirmClose = selected ? [selected] : null"
          >Close Tab…</UiButton
        >
        <UiButton variant="ghost" @click="selected = null">Cancel</UiButton>
      </div>
    </MpSheet>
    <MpSheet
      :open="confirmClose !== null"
      :title="
        confirmClose?.length === 1 ? 'Close this tab?' : `Close ${confirmClose?.length ?? 0} tabs?`
      "
      :description="`${confirmClose?.length === 1 ? 'The tab closes' : 'The tabs close'} in Chrome on your Mac. Unsaved form input is lost. Chrome's History › Recently Closed can reopen ${confirmClose?.length === 1 ? 'it' : 'them'}.`"
      @close="confirmClose = null"
    >
      <div class="flex flex-col gap-2">
        <UiButton variant="danger" :loading="c.pending['tabs.close']" @click="closeTabs">
          {{ confirmClose?.length === 1 ? 'Close Tab' : 'Close Tabs' }}
        </UiButton>
        <UiButton variant="secondary" data-autofocus @click="confirmClose = null">Cancel</UiButton>
      </div>
    </MpSheet>
  </section>
</template>
