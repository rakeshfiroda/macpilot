<script setup lang="ts">
import { AuthError } from '~/utils/authClient';

const auth = useAuth();
const route = useRoute();
const email = ref('');
const code = ref('');
const step = ref<'email' | 'code'>('email');
const busy = ref(false);
const error = ref<string | null>(null);
// Supabase sends 6 to 10 digit codes (a project setting). The length is learned from the first
// successful sign-in on this phone; until then boxes are added as digits are typed.
const MIN_LEN = 6;
const MAX_LEN = 10;
const LEN_KEY = 'mp:otp-len';
const knownLen = ref<number | null>(null);
onMounted(() => {
  const n = Number(localStorage.getItem(LEN_KEY));
  knownLen.value = n >= MIN_LEN && n <= MAX_LEN ? n : null;
});
const boxes = computed(() =>
  Math.min(
    MAX_LEN,
    Math.max(
      knownLen.value ?? MIN_LEN,
      code.value.length + (code.value.length >= MIN_LEN && !knownLen.value ? 1 : 0),
    ),
  ),
);
const codeInput = ref<HTMLInputElement | null>(null);
const codeFocused = ref(false);

// "Resend in 0:SS": a local timer; the server also rate-limits.
const resendIn = ref(0);
let resendTimer: ReturnType<typeof setInterval> | null = null;
function startResendTimer() {
  resendIn.value = 60;
  if (resendTimer) clearInterval(resendTimer);
  resendTimer = setInterval(() => {
    resendIn.value = Math.max(0, resendIn.value - 1);
    if (!resendIn.value && resendTimer) (clearInterval(resendTimer), (resendTimer = null));
  }, 1000);
}
onBeforeUnmount(() => resendTimer && clearInterval(resendTimer));

function onCodeInput(e: Event) {
  const v = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, MAX_LEN);
  const pasted = v.length - code.value.length > 1; // paste or email autofill: the whole code at once
  code.value = v;
  error.value = null;
  if (busy.value || v.length < MIN_LEN) return;
  if (knownLen.value ? v.length === knownLen.value : pasted) void verify();
}

async function sendCode() {
  error.value = null;
  if (!/^\S+@\S+\.\S+$/.test(email.value.trim()))
    return (error.value = 'Enter a valid email address.');
  busy.value = true;
  try {
    await auth.sendCode(email.value.trim());
    step.value = 'code';
    code.value = '';
    startResendTimer();
    await nextTick();
    codeInput.value?.focus();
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
  if (c.length < MIN_LEN) return (error.value = 'Enter the code from the email.');
  busy.value = true;
  try {
    await auth.verifyCode(email.value.trim(), c);
    localStorage.setItem(LEN_KEY, String(c.length));
    const next =
      typeof route.query.next === 'string' &&
      route.query.next.startsWith('/') &&
      !route.query.next.startsWith('//')
        ? route.query.next
        : '/';
    await navigateTo(next);
  } catch (e) {
    error.value = e instanceof AuthError ? e.message : 'Could not sign in. Try again.';
    code.value = '';
    codeInput.value?.focus();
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
      <UiButton type="submit" :loading="busy">Continue</UiButton>
      <p class="text-center text-[13px] text-text-2">
        We'll email you a sign-in code. No password.
      </p>
    </form>

    <form v-else class="flex flex-col gap-5" novalidate @submit.prevent="verify">
      <button
        type="button"
        class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
        @click="((step = 'email'), (code = ''), (error = null))"
      >
        <MpIcon name="back" size="size-5" /> Back
      </button>
      <div>
        <h2 class="text-[28px] font-bold tracking-tight">Check your email</h2>
        <p class="mt-1 text-[15px] text-text-2">
          Enter the code we sent to
          <span class="font-medium text-text">{{ email }}</span>.
        </p>
      </div>
      <!-- One real input (paste and email/SMS autofill work), drawn as one box per digit. -->
      <label class="relative block" for="code">
        <span class="sr-only">Email code</span>
        <span
          class="grid gap-1.5"
          :style="{ gridTemplateColumns: `repeat(${boxes}, minmax(0, 1fr))` }"
          aria-hidden="true"
        >
          <span
            v-for="i in boxes"
            :key="i"
            class="flex h-14 items-center justify-center rounded-xl bg-surface font-mono font-semibold tabular-nums transition-[box-shadow] duration-150"
            :class="[
              boxes > 8 ? 'text-[20px]' : 'text-[24px]',
              codeFocused && (code.length === i - 1 || (code.length === boxes && i === boxes))
                ? 'shadow-[inset_0_0_0_2px_var(--color-accent)]'
                : '',
            ]"
            >{{ code[i - 1] ?? '' }}</span
          >
        </span>
        <input
          id="code"
          ref="codeInput"
          :value="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          pattern="[0-9]*"
          :maxlength="MAX_LEN"
          class="absolute inset-0 size-full bg-transparent text-transparent caret-transparent opacity-[0.01] outline-none"
          @input="onCodeInput"
          @focus="codeFocused = true"
          @blur="codeFocused = false"
        />
      </label>
      <UiButton type="submit" :loading="busy" :disabled="code.length < MIN_LEN">Sign in</UiButton>
      <button
        type="button"
        class="mp-press-text min-h-11 text-[15px] text-accent disabled:text-text-2"
        :disabled="resendIn > 0 || busy"
        @click="sendCode"
      >
        {{ resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, '0')}` : 'Send a new code' }}
      </button>
    </form>

    <UiNotice v-if="error" tone="danger">{{ error }}</UiNotice>
  </main>
</template>
