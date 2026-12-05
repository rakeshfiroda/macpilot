<script setup lang="ts">
import { ApiError } from '~/utils/api';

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

async function signOut() {
  await auth.signOut();
  await navigateTo('/login');
}
</script>

<template>
  <main>
    <AppHeader title="My Macs" :subtitle="auth.session.value?.email">
      <template #right>
        <button class="min-h-11 px-2 text-[15px] text-accent" @click="signOut">Sign out</button>
      </template>
    </AppHeader>

    <UiNotice v-if="error" tone="danger" class="mb-4">{{ error }}</UiNotice>
    <MpInstallCard class="mb-4" />

    <div v-if="loading" class="flex flex-col gap-3" aria-busy="true">
      <div v-for="i in 2" :key="i" class="h-20 animate-pulse rounded-tile bg-surface" />
    </div>

    <ul v-else-if="store.devices.length" class="flex flex-col gap-3">
      <li v-for="d in store.devices" :key="d.id">
        <NuxtLink
          :to="store.identities[d.id] ? `/devices/${d.id}` : `/pair`"
          class="flex items-center gap-4 rounded-tile bg-surface p-4 active:opacity-70"
        >
          <div
            class="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-2"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M2 20h20" />
            </svg>
          </div>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[17px] font-semibold">{{ d.name }}</p>
            <p class="truncate text-[14px] text-text-2">
              {{
                store.identities[d.id]
                  ? lastSeen(d.lastSeenAt)
                  : 'Not paired with this phone. Tap to pair'
              }}
            </p>
          </div>
          <svg
            viewBox="0 0 24 24"
            class="size-5 text-text-3"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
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

    <div class="mt-6 flex flex-col gap-3">
      <UiButton variant="secondary" @click="navigateTo('/link')">Link a Mac</UiButton>
      <UiButton variant="secondary" @click="navigateTo('/pair')"
        >Pair this phone with a Mac</UiButton
      >
    </div>
  </main>
</template>
