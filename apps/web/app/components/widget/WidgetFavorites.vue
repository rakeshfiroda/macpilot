<script setup lang="ts">
/** Pinned one-tap actions and apps. Each shows its own pending, done and unavailable state. */
import { FAVORITE_ACTION_IDS, type FavoriteActionId } from '~/utils/prefs';
import { FAVORITE_ACTION_NAMES, favoriteAction } from '~/utils/favorites';

const c = useDevice();
const m = useMusic();
const route = useRoute();
const deviceId = String(route.params.id);
const { prefs, update } = usePrefs(deviceId);

const actions = computed(() =>
  prefs.value.favoriteActions.map((id) => {
    const info = favoriteAction(id, c.state.value);
    if (id === 'playPause')
      Object.assign(info, {
        label: m.playing.value ? 'Pause' : 'Play',
        icon: m.playing.value ? 'pause-solid' : 'play',
      });
    if (id === 'micMute' && c.intents['input.mute'] !== undefined) {
      const muted = c.intents['input.mute'] === true;
      Object.assign(info, {
        label: muted ? 'Unmute Mic' : 'Mute Mic',
        icon: muted ? 'mic-off' : 'mic',
      });
    }
    if (id === 'darkMode' && c.intents.appearance !== undefined)
      info.label = c.intents.appearance === true ? 'Light Mode' : 'Dark Mode';
    if (id === 'mute' && c.intents['output.mute'] !== undefined) {
      const muted = c.intents['output.mute'] === true;
      Object.assign(info, {
        label: muted ? 'Unmute' : 'Mute',
        icon: muted ? 'speaker' : 'speaker-off',
      });
    }
    return { id, ...info, cap: c.cap(info.capability) };
  }),
);
const runningIds = computed(
  () => new Set((c.state.value.apps?.running ?? []).map((a) => a.bundleId)),
);
const appsCap = computed(() => c.cap('apps.launch'));

const done = reactive<Record<string, boolean>>({});
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function flash(key: string) {
  done[key] = true;
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => (done[key] = false), 1600),
  );
}
onBeforeUnmount(() => timers.forEach((t) => clearTimeout(t)));

async function run(id: FavoriteActionId) {
  const k = `fav.${id}`;
  const s = c.state.value;
  const o = await (() => {
    switch (id) {
      case 'lock':
        return c.act(k, 'system.lock', {});
      case 'displayOff':
        return c.act(k, 'display.sleep', {});
      case 'screenOn':
        return c.act(k, 'display.wake', {});
      case 'playPause':
        // Same key as the player, so every play button shows the same requested state.
        return m.toggle();
      case 'next':
        return c.act(k, 'media.next', {});
      case 'awake1h':
        return c.act(k, 'system.keepAwake', { enabled: true, durationMinutes: 60 });
      case 'mute': {
        const muted = (c.intents['output.mute'] as boolean | undefined) ?? s.audio?.output?.muted;
        return c.actIntent(
          'output.mute',
          !muted,
          muted ? 'audio.output.unmute' : 'audio.output.mute',
          {},
        );
      }
      case 'micMute': {
        const muted = (c.intents['input.mute'] as boolean | undefined) ?? s.audio?.input?.muted;
        return c.actIntent(
          'input.mute',
          !muted,
          muted ? 'audio.input.unmute' : 'audio.input.mute',
          {},
        );
      }
      case 'darkMode': {
        // Same intent key as the Dark Mode tile, so both show the requested mode at once.
        const dark =
          (c.intents.appearance as boolean | undefined) ?? s.display?.appearance === 'dark';
        return c.actIntent('appearance', !dark, 'system.setAppearance', {
          mode: dark ? 'light' : 'dark',
        });
      }
      case 'youtube':
        return c.act(k, 'media.openPlayer', {});
    }
  })();
  if (o?.status === 'succeeded') flash(k);
}
/** Pending/on for a tile, read from the shared keys where a favorite shares one. */
function tileState(id: FavoriteActionId) {
  if (id === 'playPause') return { pending: m.togglePending.value, on: m.playing.value === true };
  if (id === 'mute') {
    const muted =
      (c.intents['output.mute'] as boolean | undefined) ?? c.state.value.audio?.output?.muted;
    return { pending: c.pending['output.mute'] === true, on: muted === true };
  }
  if (id === 'darkMode') {
    const dark =
      (c.intents.appearance as boolean | undefined) ?? c.state.value.display?.appearance === 'dark';
    return { pending: c.pending.appearance === true, on: dark };
  }
  if (id === 'micMute') {
    const muted =
      (c.intents['input.mute'] as boolean | undefined) ?? c.state.value.audio?.input?.muted;
    return { pending: c.pending['input.mute'] === true, on: muted === true };
  }
  if (id === 'awake1h')
    return {
      pending: c.pending[`fav.${id}`] === true,
      on: c.state.value.power?.keepAwake?.enabled === true,
    };
  return { pending: c.pending[`fav.${id}`] === true, on: false };
}
async function openApp(app: { bundleId: string; name: string }) {
  const k = `fav.app.${app.bundleId}`;
  const running = runningIds.value.has(app.bundleId);
  const o = await c.act(k, running ? 'apps.activate' : 'apps.launch', { bundleId: app.bundleId });
  if (o.status === 'succeeded') flash(k);
}

const error = computed(
  () =>
    Object.entries(c.errors).find(
      ([k, v]) => (k.startsWith('fav.') || k === 'output.mute' || k === 'input.mute') && v,
    )?.[1] ?? null,
);

const editing = ref(false);
function toggleAction(id: FavoriteActionId) {
  update((p) => ({
    ...p,
    favoriteActions: p.favoriteActions.includes(id)
      ? p.favoriteActions.filter((a) => a !== id)
      : FAVORITE_ACTION_IDS.filter((a) => a === id || p.favoriteActions.includes(a)),
  }));
}
function removeApp(bundleId: string) {
  update((p) => ({ ...p, favoriteApps: p.favoriteApps.filter((a) => a.bundleId !== bundleId) }));
}
</script>

<template>
  <section aria-label="Favorites">
    <div class="mb-2 flex items-center justify-between px-1">
      <h2 class="text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase">Favorites</h2>
      <button
        class="mp-press -mr-2 min-h-11 rounded-full px-3 text-[15px] text-accent"
        @click="editing = true"
      >
        Edit
      </button>
    </div>

    <p
      v-if="!actions.length && !prefs.favoriteApps.length"
      class="rounded-[18px] bg-surface p-4 text-[14px] text-text-2"
    >
      Pin the actions you use most. Tap Edit, or star apps in the Apps tab.
    </p>

    <ul v-if="actions.length" class="grid grid-cols-2 gap-3">
      <li v-for="a in actions" :key="a.id">
        <MpTile
          :title="a.label"
          :subtitle="done[`fav.${a.id}`] ? 'Done' : null"
          :on="tileState(a.id).on"
          :pending="tileState(a.id).pending"
          :disabled="!a.cap.enabled"
          :note="a.cap.note"
          :label="a.cap.note ? `${a.label} (${a.cap.note})` : a.label"
          @press="run(a.id)"
        >
          <template #icon>
            <Transition name="mp-icon">
              <MpIcon
                v-if="done[`fav.${a.id}`]"
                key="d"
                name="check"
                :class="tileState(a.id).on ? '' : 'text-success'"
              />
              <MpIcon v-else :key="a.icon" :name="a.icon" />
            </Transition>
          </template>
        </MpTile>
      </li>
    </ul>

    <ul
      v-if="prefs.favoriteApps.length"
      class="mt-3 grid grid-cols-4 gap-2 rounded-[18px] bg-surface p-2"
    >
      <li v-for="app in prefs.favoriteApps" :key="app.bundleId">
        <button
          class="mp-press flex w-full flex-col items-center gap-1 rounded-2xl p-1 text-[12px] leading-tight disabled:opacity-40"
          :disabled="!appsCap.enabled || c.pending[`fav.app.${app.bundleId}`]"
          :aria-label="`Open ${app.name}`"
          @click="openApp(app)"
        >
          <span class="relative">
            <MpAppIcon :bundle-id="app.bundleId" :name="app.name" />
            <span
              v-if="runningIds.has(app.bundleId)"
              class="absolute -bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-text-2"
              aria-hidden="true"
            />
          </span>
          <span class="w-full truncate text-center">{{ app.name }}</span>
        </button>
      </li>
    </ul>

    <Transition name="mp-fade">
      <p v-if="error" class="mt-3 text-[14px] text-danger" role="alert">{{ error }}</p>
    </Transition>

    <MpSheet :open="editing" title="Favorites" @close="editing = false">
      <ul class="flex flex-col divide-y divide-border/60">
        <li v-for="id in FAVORITE_ACTION_IDS" :key="id">
          <button
            role="switch"
            :aria-checked="prefs.favoriteActions.includes(id)"
            class="mp-press-row -mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 text-left text-[16px]"
            @click="toggleAction(id)"
          >
            {{ FAVORITE_ACTION_NAMES[id] }}
            <span
              class="flex size-6 items-center justify-center rounded-full border-2 transition-colors"
              :class="
                prefs.favoriteActions.includes(id)
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-border'
              "
              aria-hidden="true"
            >
              <MpIcon v-if="prefs.favoriteActions.includes(id)" name="check" size="size-4" />
            </span>
          </button>
        </li>
      </ul>
      <template v-if="prefs.favoriteApps.length">
        <h3 class="mt-5 mb-1 text-[13px] font-semibold tracking-wide text-text-3 uppercase">
          Apps
        </h3>
        <ul class="flex flex-col divide-y divide-border/60">
          <li
            v-for="app in prefs.favoriteApps"
            :key="app.bundleId"
            class="flex min-h-12 items-center justify-between gap-3 text-[16px]"
          >
            <span class="truncate">{{ app.name }}</span>
            <button
              class="mp-press min-h-11 shrink-0 px-2 text-[15px] text-danger"
              @click="removeApp(app.bundleId)"
            >
              Remove
            </button>
          </li>
        </ul>
      </template>
      <p class="mt-4 text-[14px] text-text-3">Add apps with the star in the Apps tab.</p>
      <UiButton class="mt-4" variant="secondary" @click="editing = false">Done</UiButton>
    </MpSheet>
  </section>
</template>
