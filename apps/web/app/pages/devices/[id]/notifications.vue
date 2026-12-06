<script setup lang="ts">
/**
 * Settings › Notifications. Turning it on asks iOS for permission (from the tap), subscribes this
 * phone and registers it with a request signed by this phone's key. Kinds are per phone.
 */
import { ALL_PUSH_KINDS, PUSH_KINDS, type PushKind } from '~/utils/push';

const deviceId = String(useRoute().params.id);
const base = `/devices/${deviceId}`;
const push = usePush(deviceId);
const error = ref('');
const notice = ref('');

onMounted(() => void push.refresh());

const busy = computed(() => push.busy.value !== '');
const blocked = computed(() => push.permission.value === 'denied');

async function act(fn: () => Promise<unknown>, done = '') {
  error.value = '';
  notice.value = '';
  try {
    await fn();
    notice.value = done;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Something went wrong.';
  }
}

function toggleMain() {
  if (busy.value) return;
  if (push.enabled.value) void act(() => push.disable());
  else
    void act(async () => {
      await push.enable([...ALL_PUSH_KINDS]);
      if (push.permission.value === 'denied')
        throw new Error(
          'Notifications are blocked for MacPilot. Allow them in iOS Settings › Notifications › MacPilot.',
        );
    });
}

function toggleKind(k: PushKind) {
  if (busy.value || !push.enabled.value) return;
  const cur = push.categories.value;
  const next = cur.includes(k)
    ? cur.filter((x) => x !== k)
    : ALL_PUSH_KINDS.filter((x) => x === k || cur.includes(x));
  void act(() => push.setCategories(next));
}

const statusText = computed(() => {
  if (push.support.value === 'needs-install') return 'Add to Home Screen first';
  if (push.support.value === 'unsupported') return 'Not supported here';
  if (push.support.value === 'not-configured') return 'Not set up on the server';
  if (blocked.value) return 'Blocked in iOS Settings';
  return push.enabled.value ? 'On' : 'Off';
});
</script>

<template>
  <div class="flex flex-col gap-5">
    <NuxtLink
      :to="`${base}/settings`"
      class="mp-press -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-[16px] text-accent"
    >
      <MpIcon name="back" size="size-5" /> Settings
    </NuxtLink>
    <MpLargeTitle title="Notifications" />

    <MpCollapse :show="push.support.value === 'needs-install'">
      <div class="rounded-tile bg-surface p-4 text-[15px] leading-snug">
        <p class="font-semibold">Open MacPilot from your Home Screen</p>
        <p class="mt-1 text-text-2">
          On iPhone, notifications only work in the Home Screen app. In Safari, tap Share, then Add
          to Home Screen, open MacPilot from there and come back to this page.
        </p>
      </div>
    </MpCollapse>

    <MpGroup
      :footer="
        push.support.value === 'not-configured'
          ? 'The server is missing its notification keys (VAPID). Add them in Vercel, then redeploy.'
          : 'Alerts from your Macs arrive on this phone even when MacPilot is closed. The text is written by the MacPilot server.'
      "
    >
      <button
        role="switch"
        :aria-checked="push.enabled.value"
        :disabled="push.support.value !== 'ok' || busy"
        class="mp-press-row block w-full text-left disabled:opacity-60"
        @click="toggleMain"
      >
        <MpRow label="Notifications" icon="bell" icon-bg="#ff3b30">
          <span
            v-if="push.busy.value === 'enable' || push.busy.value === 'disable'"
            class="text-text-3 text-[15px]"
          >
            {{ push.busy.value === 'enable' ? 'Turning on…' : 'Turning off…' }}
          </span>
          <span
            v-else-if="push.support.value !== 'ok' || blocked"
            class="truncate text-[15px] text-text-2"
            >{{ statusText }}</span
          >
          <MpToggle v-else :on="push.enabled.value" />
        </MpRow>
      </button>
    </MpGroup>

    <MpCollapse :show="push.enabled.value">
      <MpGroup title="Notify me about" footer="These choices apply to all your Macs on this phone.">
        <button
          v-for="k in PUSH_KINDS"
          :key="k.id"
          role="switch"
          :aria-checked="push.categories.value.includes(k.id)"
          :disabled="busy"
          class="mp-press-row block w-full text-left"
          @click="toggleKind(k.id)"
        >
          <div class="flex min-h-14 items-center gap-3 px-4 py-2.5">
            <span
              class="flex size-[30px] shrink-0 items-center justify-center rounded-lg text-white"
              :style="{ background: k.iconBg }"
              aria-hidden="true"
            >
              <MpIcon :name="k.icon" size="size-[18px]" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[16px]">{{ k.label }}</span>
              <span class="block text-[13px] leading-snug text-text-3">{{ k.detail }}</span>
            </span>
            <MpToggle :on="push.categories.value.includes(k.id)" />
          </div>
        </button>
      </MpGroup>
    </MpCollapse>

    <MpCollapse :show="push.enabled.value">
      <MpGroup footer="Sends one notification to this phone only.">
        <button
          class="mp-press-row block min-h-12 w-full px-4 text-left text-[16px] text-accent disabled:opacity-60"
          :disabled="busy"
          @click="act(() => push.test(), 'Sent. It should appear in a few seconds.')"
        >
          {{ push.busy.value === 'test' ? 'Sending…' : 'Send a test notification' }}
        </button>
      </MpGroup>
    </MpCollapse>

    <MpCollapse :show="Boolean(error || notice)">
      <p
        class="px-4 text-[14px] leading-snug"
        :class="error ? 'text-danger' : 'text-success'"
        role="status"
      >
        {{ error || notice }}
      </p>
    </MpCollapse>
  </div>
</template>
