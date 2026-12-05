<script setup lang="ts">
/**
 * Clipboard sharing, only when tapped: send text to the Mac's clipboard (or open a link there),
 * and get the Mac's clipboard text. Received text arrives encrypted for this one request, is
 * kept only in memory and cleared after a minute. Nothing here is stored or logged.
 */
import { createReplyKey, openReply } from '@macpilot/protocol';

const c = useDevice();
const text = ref('');
const sendCap = computed(() => c.cap('clipboard.write'));
const readCap = computed(() => c.cap('clipboard.read'));
const urlCap = computed(() => c.cap('system.openURL'));
const trimmed = computed(() => text.value.trim());
const isUrl = computed(
  () => /^https?:\/\/\S+$/i.test(trimmed.value) && trimmed.value.length <= 2048,
);

const flash = ref<string | null>(null);
let flashTimer: ReturnType<typeof setTimeout> | null = null;
function done(msg: string) {
  flash.value = msg;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (flash.value = null), 2500);
}
const localError = ref<string | null>(null);

async function send() {
  if (!trimmed.value) return;
  const o = await c.act('clip.send', 'clipboard.write', { text: text.value });
  if (o.status === 'succeeded') {
    done('On the Mac’s clipboard');
    text.value = '';
  }
}
async function openOnMac() {
  const o = await c.act('clip.open', 'system.openURL', { url: trimmed.value });
  if (o.status === 'succeeded') done('Opened on the Mac');
}
async function pasteHere() {
  localError.value = null;
  try {
    text.value = (await navigator.clipboard.readText()).slice(0, 16000);
  } catch {
    localError.value = 'This browser did not allow pasting. Long-press the box and choose Paste.';
  }
}

// ---- Get from the Mac --------------------------------------------------------
const received = ref<{ text: string; truncated: boolean } | null>(null);
let clearTimer: ReturnType<typeof setTimeout> | null = null;
function clearReceived() {
  received.value = null;
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
}
async function getFromMac() {
  localError.value = null;
  clearReceived();
  const key = await createReplyKey();
  const o = await c.act('clip.get', 'clipboard.read', { publicKey: key.publicKey });
  if (o.status !== 'succeeded' || !o.result) return;
  const r = o.result as { empty: boolean; publicKey?: string; box?: string; truncated?: boolean };
  if (r.empty || !r.publicKey || !r.box) return done('The Mac’s clipboard has no text');
  try {
    const t = await openReply(key.privateKey, r.publicKey, r.box, key.publicKey);
    received.value = { text: t, truncated: r.truncated === true };
    clearTimer = setTimeout(clearReceived, 60_000);
  } catch {
    localError.value = 'The clipboard text could not be decrypted on this phone.';
  }
}
async function copyReceived() {
  if (!received.value) return;
  try {
    await navigator.clipboard.writeText(received.value.text);
    done('Copied on this phone');
  } catch {
    localError.value = 'This browser did not allow copying. Select the text and copy it.';
  }
}
onBeforeUnmount(() => {
  clearReceived();
  if (flashTimer) clearTimeout(flashTimer);
});

const error = computed(
  () =>
    localError.value ??
    c.errors['clip.send'] ??
    c.errors['clip.open'] ??
    c.errors['clip.get'] ??
    null,
);
</script>

<template>
  <section aria-labelledby="clip-title" class="rounded-tile bg-surface p-4">
    <div class="mb-3 flex items-center justify-between">
      <h2 id="clip-title" class="flex items-center gap-2 text-[17px] font-semibold">
        <MpIcon name="clipboard" class="text-text-2" /> Clipboard
      </h2>
      <button
        type="button"
        class="mp-press-text -my-2 py-2 text-[15px] text-accent disabled:text-text-3"
        :disabled="!readCap.enabled || c.pending['clip.get']"
        @click="getFromMac"
      >
        {{ c.pending['clip.get'] ? 'Getting…' : 'Get from Mac' }}
      </button>
    </div>
    <label for="clip-text" class="sr-only">Text to send to the Mac</label>
    <textarea
      id="clip-text"
      v-model="text"
      rows="2"
      maxlength="16000"
      placeholder="Text or a link for your Mac"
      class="block min-h-[64px] w-full resize-none rounded-xl bg-surface-2 px-3 py-2.5 text-[16px] leading-snug outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-accent"
      :aria-describedby="error ? 'clip-error' : undefined"
    />
    <div class="mt-3 flex flex-wrap gap-2">
      <UiButton
        class="flex-1"
        :disabled="!trimmed || !sendCap.enabled"
        :loading="c.pending['clip.send']"
        @click="send"
      >
        Copy to Mac
      </UiButton>
      <UiButton
        v-if="isUrl"
        variant="secondary"
        class="flex-1"
        :disabled="!urlCap.enabled"
        :loading="c.pending['clip.open']"
        @click="openOnMac"
      >
        Open on Mac
      </UiButton>
      <UiButton v-else variant="secondary" @click="pasteHere">Paste</UiButton>
    </div>
    <p v-if="!sendCap.enabled && sendCap.note" class="mt-2 text-[13px] text-text-3">
      Sending: {{ sendCap.note }}
    </p>
    <p
      v-if="c.ready.value && !readCap.enabled && readCap.note"
      class="mt-1 text-[13px] text-text-3"
    >
      Getting the Mac’s clipboard: {{ readCap.note }}
    </p>
    <MpCollapse :show="!!received" gap="pt-3">
      <div class="rounded-xl bg-surface-2 p-3">
        <p class="max-h-40 overflow-y-auto text-[15px] break-words whitespace-pre-wrap select-text">
          {{ received?.text }}
        </p>
        <p v-if="received?.truncated" class="mt-1 text-[13px] text-text-3">
          Only the first 30,000 characters were sent.
        </p>
        <div class="mt-2 flex items-center gap-2">
          <UiButton variant="secondary" class="flex-1" @click="copyReceived">Copy</UiButton>
          <UiButton variant="ghost" @click="clearReceived">Clear</UiButton>
        </div>
        <p class="mt-2 text-[13px] text-text-3">Cleared from this screen after a minute.</p>
      </div>
    </MpCollapse>
    <MpCollapse :show="!!flash || !!error" gap="pt-3">
      <p
        :id="error ? 'clip-error' : undefined"
        class="text-[14px]"
        :class="error && !flash ? 'text-danger' : 'text-success'"
        role="status"
        aria-live="polite"
      >
        {{ flash ?? error }}
      </p>
    </MpCollapse>
  </section>
</template>
