<script setup lang="ts">
/** The on-phone step log and the worker's log, with Copy (see utils/diag.ts). */
const props = defineProps<{ clearable?: boolean }>();
const text = ref('');
const copied = ref(false);
async function refresh() {
  text.value = [diagText(), `browser: ${navigator.userAgent}`, '', await workerLogText()].join(
    '\n',
  );
}
onMounted(refresh);
async function copy() {
  try {
    await navigator.clipboard.writeText(text.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Clipboard refused: select the text so it can be copied by hand.
    const el = document.getElementById('mp-step-log');
    if (el) getSelection()?.selectAllChildren(el);
  }
}
function clear() {
  localStorage.removeItem(DIAG_KEY);
  void refresh();
}
</script>

<template>
  <div class="flex w-full flex-col gap-2 text-left">
    <div class="flex gap-2">
      <UiButton class="flex-1" @click="copy">{{ copied ? 'Copied' : 'Copy log' }}</UiButton>
      <UiButton v-if="props.clearable" class="flex-1" variant="ghost" @click="clear">
        Clear
      </UiButton>
    </div>
    <pre
      id="mp-step-log"
      data-testid="step-log"
      class="max-h-[50dvh] overflow-auto rounded-xl bg-surface px-3 py-2 font-mono text-[11px] leading-snug whitespace-pre-wrap break-words text-text-2 select-text"
      >{{ text }}</pre>
  </div>
</template>
