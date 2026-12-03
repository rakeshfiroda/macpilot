<script setup lang="ts">
import { AuthError } from '~/utils/authClient';

const auth = useAuth();
const route = useRoute();
const email = ref('');
const code = ref('');
const step = ref<'email' | 'code'>('email');
const busy = ref(false);
const error = ref<string | null>(null);

async function sendCode() {
  error.value = null;
  if (!/^\S+@\S+\.\S+$/.test(email.value.trim()))
    return (error.value = 'Enter a valid email address.');
  busy.value = true;
  try {
    await auth.sendCode(email.value.trim());
    step.value = 'code';
  } catch (e) {
    error.value =
      e instanceof AuthError ? e.message : 'Could not send the code. Check your connection.';
  } finally {
    busy.value = false;
  }
}

async function verify() {
  error.value = null;
  const c = code.value.replace(/\D/g, '');
  if (c.length < 6) return (error.value = 'Enter the code from the email.');
  busy.value = true;
  try {
    await auth.verifyCode(email.value.trim(), c);
    const next =
      typeof route.query.next === 'string' &&
      route.query.next.startsWith('/') &&
      !route.query.next.startsWith('//')
        ? route.query.next
        : '/';
    await navigateTo(next);
  } catch (e) {
    error.value = e instanceof AuthError ? e.message : 'Could not sign in. Try again.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="flex min-h-dvh flex-col justify-center gap-8 py-10">
    <div class="text-center">
      <div
        class="mx-auto mb-4 flex size-16 items-center justify-center rounded-[1.25rem] bg-accent text-white"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          class="size-9"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M2 20h20" />
        </svg>
      </div>
      <h1 class="text-[32px] font-bold tracking-tight">MacPilot</h1>
      <p class="mt-1 text-[17px] text-text-2">Control your Mac from anywhere.</p>
    </div>

    <UiNotice v-if="!auth.configured.value" tone="warning"
      >This deployment is not configured yet (Supabase URL missing).</UiNotice
    >

    <form v-if="step === 'email'" class="flex flex-col gap-4" novalidate @submit.prevent="sendCode">
      <UiField
        id="email"
        v-model="email"
        label="Email"
        type="email"
        inputmode="email"
        autocomplete="email"
        placeholder="you@example.com"
      />
      <UiButton type="submit" :loading="busy">Send sign-in code</UiButton>
    </form>

    <form v-else class="flex flex-col gap-4" novalidate @submit.prevent="verify">
      <p class="text-[15px] text-text-2">
        We sent a 6-digit code to <span class="font-medium text-text">{{ email }}</span>.
      </p>
      <UiField
        id="code"
        v-model="code"
        label="Code"
        inputmode="numeric"
        autocomplete="one-time-code"
        placeholder="123456"
        mono
        :maxlength="10"
      />
      <UiButton type="submit" :loading="busy">Sign in</UiButton>
      <UiButton variant="ghost" @click="((step = 'email'), (code = ''))"
        >Use a different email</UiButton
      >
    </form>

    <UiNotice v-if="error" tone="danger">{{ error }}</UiNotice>
  </main>
</template>
