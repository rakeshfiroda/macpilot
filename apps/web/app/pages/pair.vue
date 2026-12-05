<script setup lang="ts">
import { ApiError, api } from '~/utils/api';

interface Claim {
  challengeId: string;
  deviceId: string;
  deviceName: string;
  controllerId: string;
  keyId: string;
  fingerprint: string;
}

const route = useRoute();
const auth = useAuth();
const store = useControllerStore();
const code = ref(typeof route.query.code === 'string' ? route.query.code : '');
const name = ref(defaultName());
const busy = ref(false);
const error = ref<string | null>(null);
const claim = ref<Claim | null>(null);
const outcome = ref<'waiting' | 'approved' | 'rejected' | 'expired'>('waiting');
let poll: ReturnType<typeof setTimeout> | null = null;

function defaultName() {
  if (import.meta.server) return 'My phone';
  const ua = navigator.userAgent;
  return /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android phone'
        : 'Browser';
}
function platform() {
  const ua = navigator.userAgent;
  return /iPhone|iPad/.test(ua)
    ? 'ios'
    : /Android/.test(ua)
      ? 'android'
      : /Mac/.test(ua)
        ? 'macos'
        : /Windows/.test(ua)
          ? 'windows'
          : /Linux/.test(ua)
            ? 'linux'
            : 'other';
}

async function submit() {
  error.value = null;
  busy.value = true;
  try {
    const key = await store.pendingKey();
    claim.value = await api<Claim>('/api/v1/pairing/claim', {
      accessToken: await auth.accessToken(),
      body: {
        code: code.value,
        controllerName: name.value.trim() || 'Phone',
        controllerPlatform: platform(),
        publicKey: key.publicKey,
      },
    });
    schedulePoll();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Could not pair. Try again.';
  } finally {
    busy.value = false;
  }
}

function schedulePoll() {
  poll = setTimeout(checkStatus, 2000);
}

async function checkStatus() {
  if (!claim.value) return;
  try {
    const s = await api<{ status: string }>(`/api/v1/pairing/${claim.value.challengeId}/status`, {
      accessToken: await auth.accessToken(),
    });
    if (s.status === 'approved') {
      await store.savePaired(
        claim.value.deviceId,
        claim.value.controllerId,
        claim.value.keyId,
        name.value.trim() || 'Phone',
      );
      outcome.value = 'approved';
      return;
    }
    if (s.status === 'rejected' || s.status === 'expired') {
      outcome.value = s.status;
      return;
    }
  } catch (e) {
    if (e instanceof ApiError && !e.body.retryable && e.status !== 0) {
      error.value = e.message;
      return;
    }
  }
  schedulePoll();
}

onBeforeUnmount(() => poll && clearTimeout(poll));
</script>

<template>
  <main>
    <AppHeader title="Pair this phone" back="/" />

    <template v-if="!claim">
      <p class="mb-5 text-[15px] text-text-2">
        On your Mac, choose <span class="font-medium text-text">Pair a phone</span> in the MacPilot
        menu. Scan the QR code with your camera, or type the code here.
      </p>
      <form class="flex flex-col gap-4" novalidate @submit.prevent="submit">
        <UiField
          id="code"
          v-model="code"
          label="Pairing code"
          placeholder="XXXXX-XXXXX"
          mono
          :maxlength="14"
        />
        <UiField id="name" v-model="name" label="Name for this phone" :maxlength="80" />
        <UiButton type="submit" :loading="busy" :disabled="code.trim().length < 10"
          >Continue</UiButton
        >
      </form>
    </template>

    <div v-else-if="outcome === 'waiting'" class="flex flex-col gap-5">
      <div class="text-center">
        <span
          class="mx-auto mb-3 flex size-14 items-center justify-center rounded-[16px] bg-accent text-on-accent"
          aria-hidden="true"
        >
          <MpIcon name="shield" size="size-8" />
        </span>
        <h2 class="text-[24px] font-bold tracking-tight">Approve on your Mac</h2>
        <p class="mt-1 text-[15px] text-text-2">
          Check that <span class="font-medium text-text">{{ claim.deviceName }}</span> shows the
          same security code, then click <span class="font-medium text-text">Approve</span> there.
        </p>
      </div>
      <section class="rounded-tile bg-surface p-4 text-center" aria-label="Security code">
        <p class="text-[12px] font-semibold tracking-[0.06em] text-text-2 uppercase">
          Security code
        </p>
        <p class="sr-only" data-testid="fingerprint">{{ claim.fingerprint }}</p>
        <div class="mt-3 flex justify-center gap-2" aria-hidden="true">
          <span
            v-for="(g, i) in fingerprintGroups(claim.fingerprint)"
            :key="i"
            class="rounded-[10px] bg-surface-2 px-3 py-2 font-mono text-[24px] font-semibold tracking-[0.08em]"
            >{{ g }}</span
          >
        </div>
      </section>
      <div
        class="flex items-center gap-3 rounded-tile bg-surface p-4 text-[15px] text-text-2"
        role="status"
      >
        <span
          class="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
        Waiting for your Mac…
      </div>
      <UiNotice tone="warning">If the codes are different, click Reject on the Mac.</UiNotice>
    </div>

    <div v-else-if="outcome === 'approved'" class="flex flex-col gap-4">
      <UiNotice tone="success"
        >Paired with <span class="font-semibold">{{ claim.deviceName }}</span>.</UiNotice
      >
      <UiButton @click="navigateTo(`/devices/${claim.deviceId}`)">Open controls</UiButton>
    </div>

    <div v-else class="flex flex-col gap-4">
      <UiNotice tone="danger">{{
        outcome === 'rejected' ? 'Pairing was rejected on the Mac.' : 'The pairing request expired.'
      }}</UiNotice>
      <UiButton variant="secondary" @click="((claim = null), (outcome = 'waiting'), (code = ''))"
        >Try again</UiButton
      >
    </div>

    <UiNotice v-if="error" tone="danger" class="mt-4">{{ error }}</UiNotice>
  </main>
</template>
