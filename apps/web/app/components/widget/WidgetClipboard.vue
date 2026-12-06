<script setup lang="ts">
/**
 * Clipboard sharing, only when tapped: send text to the Mac's clipboard (or open a link there),
 * get the Mac's clipboard, and see its recent history. Text from the Mac arrives encrypted for
 * that one request, is kept only in memory here and cleared after a minute or when the history
 * closes. Nothing here is stored or logged. Every button answers a tap: if something is off on
 * the Mac, the steps to turn it on appear instead of a silent, greyed-out button.
 */
import { createReplyKey, openReply } from '@macpilot/protocol';
import { ago } from '~/utils/time';

const c = useDevice();
const text = ref('');
const sendCap = computed(() => c.cap('clipboard.write'));
const readCap = computed(() => c.cap('clipboard.read'));
const historyCap = computed(() => c.cap('clipboard.history'));
const urlCap = computed(() => c.cap('system.openURL'));
const trimmed = computed(() => text.value.trim());
const isUrl = computed(
  () => /^https?:\/\/\S+$/i.test(trimmed.value) && trimmed.value.length <= 2048,
);
const online = computed(() => c.ready.value);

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
async function copyHere(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    localError.value = 'This browser did not allow copying. Select the text and copy it.';
    return false;
  }
}

// ---- What's off on the Mac (shown when a button is tapped) -------------------
type Need = 'read' | 'history';
const setupFor = ref<Need | null>(null);
const setupSteps = computed(() => {
  const steps = [
    {
      label: 'Phones can read this Mac’s clipboard',
      done: readCap.value.enabled,
    },
  ];
  if (setupFor.value === 'history')
    steps.push({
      label: 'Remember recent clipboard text for phones',
      done: historyCap.value.enabled,
    });
  return steps;
});
const setupOld = computed(
  () => setupFor.value === 'history' && historyCap.value.reason === 'VERSION_INCOMPATIBLE',
);
// Turned on at the Mac while the steps are showing: close them and carry on.
watch(
  () => (setupFor.value === 'history' ? historyCap.value.enabled : readCap.value.enabled),
  (on) => {
    if (!on || !setupFor.value) return;
    const was = setupFor.value;
    setupFor.value = null;
    if (was === 'history') openHistory();
    else void getFromMac();
  },
);

// ---- Get from the Mac --------------------------------------------------------
const received = ref<{ text: string; truncated: boolean; at: number } | null>(null);
const receivedCopied = ref(false);
let clearTimer: ReturnType<typeof setTimeout> | null = null;
function clearReceived() {
  received.value = null;
  receivedCopied.value = false;
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
}
async function getFromMac() {
  localError.value = null;
  if (!online.value) return;
  if (!readCap.value.enabled) {
    setupFor.value = setupFor.value === 'read' ? null : 'read';
    return;
  }
  setupFor.value = null;
  clearReceived();
  const key = await createReplyKey();
  const o = await c.act('clip.get', 'clipboard.read', { publicKey: key.publicKey });
  if (o.status !== 'succeeded' || !o.result) return;
  const r = o.result as { empty: boolean; publicKey?: string; box?: string; truncated?: boolean };
  if (r.empty || !r.publicKey || !r.box) return done('The Mac’s clipboard has no text');
  try {
    const t = await openReply(key.privateKey, r.publicKey, r.box, key.publicKey);
    received.value = { text: t, truncated: r.truncated === true, at: Date.now() };
    clearTimer = setTimeout(clearReceived, 60_000);
  } catch {
    localError.value = 'The clipboard text could not be decrypted on this phone.';
  }
}
async function copyReceived() {
  if (!received.value) return;
  if (await copyHere(received.value.text)) {
    receivedCopied.value = true;
    setTimeout(() => (receivedCopied.value = false), 1600);
  }
}

// ---- History (the Mac keeps it in memory) -----------------------------------
interface HistoryItem {
  text: string;
  at: number;
  cut: boolean;
}
const historyOpen = ref(false);
const historyItems = ref<HistoryItem[] | null>(null);
const historyTruncated = ref(false);
const historyError = ref<string | null>(null);
const copiedAt = ref<number | null>(null);
const now = ref(Date.now());

function openHistory() {
  localError.value = null;
  if (!online.value) return;
  if (!historyCap.value.enabled) {
    setupFor.value = setupFor.value === 'history' ? null : 'history';
    return;
  }
  setupFor.value = null;
  historyOpen.value = true;
  void loadHistory();
}
async function loadHistory() {
  historyItems.value = null;
  historyError.value = null;
  now.value = Date.now();
  const key = await createReplyKey();
  const o = await c.act('clip.history', 'clipboard.history', { publicKey: key.publicKey });
  if (o.status !== 'succeeded' || !o.result) {
    historyError.value = c.errors['clip.history'] ?? 'Could not get the history.';
    historyItems.value = [];
    return;
  }
  const r = o.result as { count: number; publicKey?: string; box?: string; truncated?: boolean };
  historyTruncated.value = r.truncated === true;
  if (!r.count || !r.publicKey || !r.box) {
    historyItems.value = [];
    return;
  }
  try {
    const json = await openReply(key.privateKey, r.publicKey, r.box, key.publicKey);
    const list = JSON.parse(json) as unknown;
    historyItems.value = Array.isArray(list)
      ? list
          .filter(
            (x): x is HistoryItem => !!x && typeof x.text === 'string' && typeof x.at === 'number',
          )
          .map((x) => ({ text: x.text, at: x.at, cut: x.cut === true }))
      : [];
  } catch {
    historyError.value = 'The history could not be decrypted on this phone.';
    historyItems.value = [];
  }
}
async function copyFromHistory(item: HistoryItem) {
  if (await copyHere(item.text)) {
    copiedAt.value = item.at;
    setTimeout(() => {
      if (copiedAt.value === item.at) copiedAt.value = null;
    }, 1600);
  }
}
function closeHistory() {
  historyOpen.value = false;
  // Not kept on this phone once closed.
  historyItems.value = null;
  copiedAt.value = null;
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
    <h2 id="clip-title" class="mb-3 flex items-center gap-2 text-[17px] font-semibold">
      <MpIcon name="clipboard" class="text-text-2" /> Clipboard
    </h2>

    <!-- To the Mac -->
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
      <UiButton v-else variant="secondary" class="!w-auto" @click="pasteHere">Paste</UiButton>
    </div>
    <p v-if="!sendCap.enabled && sendCap.note" class="mt-2 text-[13px] text-text-3">
      Sending: {{ sendCap.note }}
    </p>

    <!-- From the Mac -->
    <div class="mt-4 border-t border-border/60 pt-4">
      <p class="mb-2 text-[13px] font-semibold tracking-[0.05em] text-text-2 uppercase">
        From your Mac
      </p>
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="clip-get"
          class="mp-press flex min-h-14 items-center gap-2.5 rounded-xl bg-surface-2 px-3 text-left disabled:opacity-40"
          :disabled="!online"
          :aria-expanded="setupFor === 'read' || undefined"
          :aria-busy="c.pending['clip.get'] || undefined"
          @click="getFromMac"
        >
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent"
          >
            <span
              v-if="c.pending['clip.get']"
              class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
              aria-hidden="true"
            />
            <MpIcon v-else name="download" size="size-[18px]" />
          </span>
          <span class="min-w-0">
            <span class="block truncate text-[15px] leading-tight font-semibold">
              {{ c.pending['clip.get'] ? 'Getting…' : 'Copied now' }}
            </span>
            <span class="block truncate text-[13px] text-text-3">
              {{
                readCap.enabled
                  ? 'What’s copied now'
                  : online
                    ? 'Needs a Mac setting'
                    : 'Mac offline'
              }}
            </span>
          </span>
        </button>
        <button
          type="button"
          data-testid="clip-history"
          class="mp-press flex min-h-14 items-center gap-2.5 rounded-xl bg-surface-2 px-3 text-left disabled:opacity-40"
          :disabled="!online"
          :aria-expanded="setupFor === 'history' || undefined"
          @click="openHistory"
        >
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent"
          >
            <MpIcon name="clock" size="size-[18px]" />
          </span>
          <span class="min-w-0">
            <span class="block truncate text-[15px] leading-tight font-semibold">History</span>
            <span class="block truncate text-[13px] text-text-3">
              {{
                historyCap.enabled
                  ? 'Last 20 copied'
                  : historyCap.reason === 'VERSION_INCOMPATIBLE'
                    ? 'Update the Mac app'
                    : online
                      ? 'Needs a Mac setting'
                      : 'Mac offline'
              }}
            </span>
          </span>
        </button>
      </div>

      <!-- What to turn on, shown on tap -->
      <MpCollapse :show="!!setupFor" gap="pt-3">
        <div
          data-testid="clip-setup"
          class="rounded-xl border border-border/60 p-3"
          role="region"
          aria-label="Turn on in MacPilot on your Mac"
        >
          <template v-if="setupOld">
            <p class="text-[15px] font-semibold">Update MacPilot on your Mac</p>
            <p class="mt-1 text-[14px] leading-snug text-text-2">
              Clipboard history needs the newest MacPilot app on the Mac.
            </p>
          </template>
          <template v-else>
            <p class="text-[15px] font-semibold">Turn this on in MacPilot on your Mac</p>
            <p class="mt-1 text-[14px] leading-snug text-text-2">
              Click the MacPilot icon in the menu bar → Settings → Clipboard:
            </p>
            <ol class="mt-2 flex flex-col gap-1.5">
              <li
                v-for="(s, i) in setupSteps"
                :key="s.label"
                class="flex items-center gap-2.5 text-[14px]"
              >
                <span
                  class="flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold transition-colors duration-200"
                  :class="s.done ? 'bg-success text-white' : 'bg-surface-2 text-text-2'"
                  aria-hidden="true"
                >
                  <MpIcon v-if="s.done" name="check" size="size-3.5" />
                  <template v-else>{{ i + 1 }}</template>
                </span>
                <span :class="s.done ? 'text-text-3 line-through' : ''">“{{ s.label }}”</span>
                <span class="sr-only">{{ s.done ? '(on)' : '(off)' }}</span>
              </li>
            </ol>
            <p class="mt-2 text-[13px] text-text-3">
              This updates here as soon as you switch it on.
              {{
                setupFor === 'history'
                  ? 'History stays in the Mac’s memory only and clears when it locks or sleeps.'
                  : ''
              }}
            </p>
          </template>
        </div>
      </MpCollapse>

      <!-- What the Mac sent -->
      <MpCollapse :show="!!received" gap="pt-3">
        <div class="rounded-xl bg-surface-2 p-3" data-testid="clip-received">
          <p class="mb-1 text-[13px] text-text-3">On the Mac’s clipboard</p>
          <p
            class="max-h-40 overflow-y-auto text-[15px] break-words whitespace-pre-wrap select-text"
          >
            {{ received?.text }}
          </p>
          <p v-if="received?.truncated" class="mt-1 text-[13px] text-text-3">
            Only the first 30,000 characters were sent.
          </p>
          <div class="mt-3 flex items-center gap-2">
            <UiButton class="flex-1" @click="copyReceived">
              <Transition name="mp-icon" mode="out-in">
                <MpIcon v-if="receivedCopied" key="ok" name="check" size="size-5" />
                <MpIcon v-else key="copy" name="clipboard" size="size-5" />
              </Transition>
              {{ receivedCopied ? 'Copied' : 'Copy on this phone' }}
            </UiButton>
            <UiButton variant="ghost" class="!w-auto" @click="clearReceived">Clear</UiButton>
          </div>
          <p class="mt-2 text-[13px] text-text-3">Cleared from this screen after a minute.</p>
        </div>
      </MpCollapse>
    </div>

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

    <MpSheet :open="historyOpen" title="Mac clipboard history" @close="closeHistory">
      <Transition name="mp-fade" mode="out-in">
        <ul
          v-if="historyItems === null"
          key="loading"
          class="flex flex-col gap-2"
          aria-label="Loading"
          aria-busy="true"
        >
          <li v-for="n in 3" :key="n" class="h-[60px] animate-pulse rounded-xl bg-surface-2" />
        </ul>
        <div v-else-if="historyError" key="error" class="flex flex-col gap-3">
          <UiNotice tone="danger">{{ historyError }}</UiNotice>
          <UiButton variant="secondary" @click="loadHistory">Try again</UiButton>
        </div>
        <div
          v-else-if="!historyItems.length"
          key="empty"
          class="flex flex-col items-center gap-2 py-8 text-center"
        >
          <span
            class="flex size-12 items-center justify-center rounded-full bg-surface-2 text-text-2"
            aria-hidden="true"
          >
            <MpIcon name="clock" />
          </span>
          <p class="text-[17px] font-semibold">Nothing copied yet</p>
          <p class="max-w-xs text-[15px] leading-snug text-text-2">
            Text you copy on the Mac shows up here. The list starts empty after the Mac locks or
            sleeps.
          </p>
        </div>
        <ul
          v-else
          key="list"
          data-testid="clip-history-list"
          class="flex flex-col divide-y divide-border/60"
        >
          <li v-for="item in historyItems" :key="item.at + item.text.length">
            <button
              type="button"
              class="mp-press-row -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left"
              :aria-label="`Copy: ${item.text.slice(0, 80)}`"
              @click="copyFromHistory(item)"
            >
              <span class="min-w-0 flex-1">
                <span
                  class="line-clamp-2 text-[15px] leading-snug break-words whitespace-pre-line"
                  >{{ item.text }}</span
                >
                <span class="mt-0.5 block text-[13px] text-text-3">
                  {{ ago(now - item.at) }}{{ item.cut ? ' · shortened' : '' }}
                </span>
              </span>
              <span
                class="flex size-8 shrink-0 items-center justify-center rounded-full"
                :class="copiedAt === item.at ? 'bg-success/15 text-success' : 'text-accent'"
              >
                <Transition name="mp-icon" mode="out-in">
                  <MpIcon v-if="copiedAt === item.at" key="ok" name="check" size="size-[18px]" />
                  <MpIcon v-else key="copy" name="clipboard" size="size-[18px]" />
                </Transition>
              </span>
            </button>
          </li>
        </ul>
      </Transition>
      <p v-if="historyTruncated" class="mt-3 text-[13px] text-text-3">
        Long items were shortened to fit.
      </p>
      <p class="mt-4 text-[13px] leading-snug text-text-3">
        Tap an item to copy it on this phone. Kept only in your Mac’s memory; this phone forgets it
        when you close this.
      </p>
      <div class="mt-4 flex gap-2">
        <UiButton variant="secondary" class="flex-1" @click="loadHistory">Refresh</UiButton>
        <UiButton variant="secondary" class="flex-1" @click="closeHistory">Done</UiButton>
      </div>
    </MpSheet>
  </section>
</template>
