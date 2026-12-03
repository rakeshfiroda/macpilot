<script setup lang="ts">
import { ApiError, api } from '~/utils/api';

const route = useRoute();
const auth = useAuth();
const code = ref(typeof route.query.code === 'string' ? route.query.code : '');
const busy = ref(false);
const error = ref<string | null>(null);
const linked = ref<{ deviceId: string; deviceName: string } | null>(null);

async function submit() {
  error.value = null;
  busy.value = true;
  try {
    linked.value = await api('/api/v1/devices/enroll/approve', {
      accessToken: await auth.accessToken(),
      body: { code: code.value },
    });
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Could not link the Mac.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main>
    <AppHeader title="Link a Mac" back="/" />
    <template v-if="!linked">
      <p class="mb-5 text-[15px] text-text-2">
        On your Mac, open MacPilot from the menu bar and choose
        <span class="font-medium text-text">Link to account</span>. Enter the code it shows. Only do
        this for a Mac you own.
      </p>
      <form class="flex flex-col gap-4" novalidate @submit.prevent="submit">
        <UiField
          id="code"
          v-model="code"
          label="Code from your Mac"
          placeholder="XXXX-XXXX"
          mono
          :maxlength="12"
        />
        <UiButton type="submit" :loading="busy" :disabled="code.trim().length < 8"
          >Link Mac</UiButton
        >
      </form>
    </template>
    <div v-else class="flex flex-col gap-4">
      <UiNotice tone="success"
        ><span class="font-semibold">{{ linked.deviceName }}</span> is linked to your
        account.</UiNotice
      >
      <p class="text-[15px] text-text-2">
        Next, pair this phone: on the Mac choose
        <span class="font-medium text-text">Pair a phone</span>.
      </p>
      <UiButton @click="navigateTo('/pair')">Pair this phone</UiButton>
    </div>
    <UiNotice v-if="error" tone="danger" class="mt-4">{{ error }}</UiNotice>
  </main>
</template>
