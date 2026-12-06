<script setup lang="ts">
import { ApiError } from '~/utils/api';
import type { CachedState } from '~/utils/stateCache';

const store = useControllerStore();
const auth = useAuth();
const error = ref<string | null>(null);
const loading = ref(true);

onMounted(async () => {
  try {
    await store.load();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Could not load your Macs.';
  } finally {
    loading.value = false;
  }
});

function lastSeen(iso: string | null) {
  if (!iso) return 'Never connected';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 2) return 'Seen just now';
  if (mins < 60) return `Seen ${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `Seen ${h} h ago` : `Seen ${new Date(iso).toLocaleDateString()}`;
}

/** Last known values this phone saved for a Mac (never invented; omitted when none). */
function cached(deviceId: string) {
  const uid = auth.session.value?.userId;
  if (!uid || !import.meta.client) return null;
  const c = readLocal<CachedState>(localKey(uid, deviceId, 'state'));
  if (!c?.state) return null;
  const s = c.state;
  const stats: Array<{ label: string; value: string }> = [];
  if (s.power?.battery?.percent != null)
    stats.push({ label: 'Battery', value: `${s.power.battery.percent}%` });
  const vol = s.audio?.output?.volume;
  if (vol != null)
    stats.push({
      label: 'Volume',
      value: s.audio?.output?.muted ? 'Muted' : `${Math.round(vol)}%`,
    });
  if (s.power?.keepAwake)
    stats.push({ label: 'Remote Access', value: s.power.keepAwake.enabled ? 'On' : 'Off' });
  return {
    os: s.device?.osVersion ? `macOS ${s.device.osVersion}` : null,
    stats,
    stale: Date.now() - c.savedAt > 120_000,
  };
}
const online = (iso: string | null) => !!iso && Date.now() - Date.parse(iso) < 120_000;

async function signOut() {
  await auth.signOut();
  await navigateTo('/login');
}
</script>

<template>
  <main class="flex flex-col gap-4 pt-4">
    <MpLargeTitle title="My Macs" :subtitle="auth.session.value?.email">
      <div class="flex items-center gap-2">
        <MpUpdateButton />
        <button class="mp-press min-h-11 px-1 text-[15px] text-accent" @click="signOut">
          Sign out
        </button>
      </div>
    </MpLargeTitle>

    <UiNotice v-if="error" tone="danger">{{ error }}</UiNotice>

    <div v-if="loading" class="flex flex-col gap-3" aria-busy="true">
      <div v-for="i in 2" :key="i" class="h-32 animate-pulse rounded-tile bg-surface" />
    </div>

    <ul v-else-if="store.devices.length" class="flex flex-col gap-3">
      <li v-for="d in store.devices" :key="d.id">
        <NuxtLink
          :to="store.identities[d.id] ? `/devices/${d.id}` : `/pair`"
          class="mp-press block rounded-tile bg-surface p-4"
        >
          <div class="flex items-center gap-3.5">
            <div
              class="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-surface-2"
              aria-hidden="true"
            >
              <MpIcon name="display" size="size-7" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[18px] font-semibold">{{ d.name }}</p>
              <p class="flex items-center gap-1.5 truncate text-[14px] text-text-2">
                <span
                  v-if="store.identities[d.id]"
                  class="size-2 shrink-0 rounded-full"
                  :class="online(d.lastSeenAt) ? 'bg-success' : 'bg-text-3'"
                  aria-hidden="true"
                />
                {{
                  store.identities[d.id]
                    ? online(d.lastSeenAt)
                      ? 'Online'
                      : lastSeen(d.lastSeenAt)
                    : 'Not paired with this phone. Tap to pair'
                }}<template v-if="cached(d.id)?.os"> · {{ cached(d.id)!.os }}</template>
              </p>
            </div>
            <MpIcon name="chevron" size="size-5 text-text-3" />
          </div>
          <template v-if="store.identities[d.id] && cached(d.id)?.stats.length">
            <dl class="mt-4 grid grid-cols-3 gap-2">
              <div
                v-for="st in cached(d.id)!.stats"
                :key="st.label"
                class="rounded-[12px] bg-surface-2 px-3 py-2"
              >
                <dt class="truncate text-[12px] text-text-2">{{ st.label }}</dt>
                <dd class="text-[17px] font-semibold tabular-nums">{{ st.value }}</dd>
              </div>
            </dl>
            <p v-if="cached(d.id)!.stale" class="mt-2 text-[12px] text-text-2">Last known values</p>
          </template>
        </NuxtLink>
      </li>
    </ul>

    <UiCard v-else class="text-center">
      <p class="text-[17px] font-semibold">No Mac linked yet</p>
      <p class="mt-1 text-[15px] text-text-2">
        Install MacPilot on your Mac, choose
        <span class="font-medium text-text">Link to account</span>, then enter the code it shows.
      </p>
    </UiCard>

    <MpInstallCard />

    <MpGroup>
      <MpRow label="Link another Mac" to="/link" icon="plus-square" icon-bg="#0a84ff" />
      <MpRow label="Pair this phone with a Mac" to="/pair" icon="phone" icon-bg="#34c759" />
    </MpGroup>
    <MpAppVersion />
    <MpGroup>
      <MpRow label="Step log" to="/diag" icon="activity" icon-bg="#8e8e93" />
    </MpGroup>
  </main>
</template>
