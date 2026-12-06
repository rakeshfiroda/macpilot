<script setup lang="ts">
/** Control tab: the user's dashboard of widgets, in their order, hiding what this Mac can't do. */
import type { WidgetId } from '~/utils/prefs';
import { STEPS_KEY } from '~/composables/useDeviceControl';

crumb('control tab: setup');
const c = useDevice();
onMounted(() => crumb('control tab: shown'));
const deviceId = String(useRoute().params.id);

const { prefs } = usePrefs(deviceId);
const route = useRoute();
const router = useRouter();
const customizing = ref(false);
// Settings › Customize widgets opens the sheet here.
watch(
  () => route.query.customize,
  (q) => {
    if (q !== '1') return;
    customizing.value = true;
    void router.replace({ query: {} });
  },
  { immediate: true },
);

const unsupportedCap = (name: string) =>
  (c.state.value.capabilities?.[name] as { supported?: boolean } | undefined)?.supported === false;

/** Widgets this Mac cannot support at all (not just "unavailable right now"). */
const unsupported = computed(() => {
  const s = new Set<WidgetId>();
  if (unsupportedCap('display.brightness')) s.add('brightness');
  if (unsupportedCap('audio.input.volume')) s.add('input');
  if (unsupportedCap('media.control')) s.add('nowPlaying');
  // A known state without a battery means a desktop Mac.
  if (c.state.value.power && !c.state.value.power.battery) s.add('battery');
  return s;
});

const shown = computed(() =>
  prefs.value.widgets.filter(
    (w) =>
      w.visible &&
      !(w.id === 'battery' && !c.state.value.power?.battery) &&
      !(prefs.value.hideUnsupported && unsupported.value.has(w.id)),
  ),
);
const status = computed(() => statusLine(c));
const store = useControllerStore();
const deviceName = computed(
  () => c.state.value.device?.name ?? store.devices.find((d) => d.id === deviceId)?.name ?? 'Mac',
);
const wide = new Set<WidgetId>(['favorites', 'scenes', 'actions']);

// Step-by-step mode (see utils/diag.ts): add one card at a time and note each, then start live.
const steps = inject(STEPS_KEY, null);
const revealed = ref(steps?.on ? 0 : Number.POSITIVE_INFINITY);
const visible = computed(() => shown.value.slice(0, revealed.value));
onMounted(async () => {
  if (!steps?.on) return;
  await settle();
  crumb('steps: header ok');
  for (let i = 0; i < shown.value.length; i++) {
    const title = WIDGET_INFO[shown.value[i]!.id].title;
    crumb(`steps: adding ${title}`);
    revealed.value = i + 1;
    await settle();
    crumb(`steps: ${title} ok`);
  }
  revealed.value = Number.POSITIVE_INFINITY;
  steps.done();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <MpLargeTitle :title="deviceName" :subtitle="status.text" :tone="status.tone">
      <button
        class="mp-press inline-flex h-8 items-center rounded-full bg-surface-2 px-3 text-[14px] font-medium"
        @click="customizing = true"
      >
        Customize
      </button>
    </MpLargeTitle>
    <TransitionGroup
      tag="div"
      name="mp-move"
      class="grid grid-cols-1 gap-3.5 md:grid-cols-2 md:items-start"
    >
      <div v-for="w in visible" :key="w.id" :class="wide.has(w.id) ? 'md:col-span-2' : ''">
        <MpBoundary :label="WIDGET_INFO[w.id].title">
          <WidgetFavorites v-if="w.id === 'favorites'" />
          <WidgetScenes v-else-if="w.id === 'scenes'" />
          <WidgetClipboard v-else-if="w.id === 'clipboard'" />
          <WidgetNowPlaying v-else-if="w.id === 'nowPlaying'" />
          <MpAudioCard v-else-if="w.id === 'output'" scope="output" />
          <WidgetActions v-else-if="w.id === 'actions'" />
          <WidgetBrightness v-else-if="w.id === 'brightness'" />
          <MpAudioCard v-else-if="w.id === 'input'" scope="input" />
          <WidgetBattery v-else-if="w.id === 'battery'" />
        </MpBoundary>
      </div>
    </TransitionGroup>
    <p v-if="!shown.length" class="py-10 text-center text-[15px] text-text-2">
      Every widget is hidden.
    </p>
    <MpCustomizeSheet
      :open="customizing"
      :device-id="deviceId"
      :unsupported="unsupported"
      @close="customizing = false"
    />
  </div>
</template>
