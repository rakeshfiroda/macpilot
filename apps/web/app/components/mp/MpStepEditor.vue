<script setup lang="ts">
/** Settings for one scene step (volume, wait, link, app, device…). Edits the payload in place. */
import { stepKind, type SceneStep } from '~/utils/automation';

const props = defineProps<{ step: SceneStep; index: number }>();
const c = useDevice();
const kind = computed(() => stepKind(props.step.type));
const p = computed(() => props.step.payload as Record<string, unknown>);
const set = (k: string, v: unknown) => (p.value[k] = v);
const id = computed(() => `step-${props.index}`);

onMounted(() => {
  if (kind.value?.editor === 'app') void c.loadInstalled();
});
const apps = computed(() => {
  const list = [...(c.installed.value ?? [])];
  const cur = p.value.bundleId;
  if (typeof cur === 'string' && cur && !list.some((a) => a.bundleId === cur))
    list.unshift({ bundleId: cur, name: cur });
  return list;
});
const devices = computed(() =>
  kind.value?.editor === 'inputDevice'
    ? (c.state.value.audio?.input?.devices ?? [])
    : (c.state.value.audio?.output?.devices ?? []),
);

const awakeOptions = [
  { value: '60', label: '1 hour' },
  { value: '240', label: '4 hours' },
  { value: 'on', label: 'Until off' },
  { value: 'off', label: 'Turn off' },
] as const;
const awake = computed({
  get: () =>
    p.value.enabled !== true
      ? 'off'
      : typeof p.value.durationMinutes === 'number'
        ? (String(p.value.durationMinutes) as '60' | '240')
        : 'on',
  set: (v: string) => {
    for (const k of Object.keys(p.value)) Reflect.deleteProperty(p.value, k);
    if (v === 'off') p.value.enabled = false;
    else {
      p.value.enabled = true;
      if (v !== 'on') p.value.durationMinutes = Number(v);
    }
  },
});
const direction = computed({
  get: () => (p.value.direction === 'up' ? 'up' : 'down') as 'up' | 'down',
  set: (v: 'up' | 'down') => set('direction', v),
});
const mode = computed({
  get: () => (p.value.mode === 'light' ? 'light' : 'dark') as 'dark' | 'light',
  set: (v: 'dark' | 'light') => set('mode', v),
});
const seconds = computed(() => Number(p.value.seconds) || 1);
const urlInvalid = computed(
  () =>
    kind.value?.editor === 'url' && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(String(p.value.url ?? '')),
);
const field =
  'block h-11 w-full rounded-xl bg-surface px-3 text-[16px] outline-none focus-visible:outline-2 focus-visible:outline-accent';
</script>

<template>
  <div v-if="kind && kind.editor !== 'none'" class="flex flex-col gap-2">
    <template v-if="kind.editor === 'volume'">
      <div class="flex items-center justify-between text-[14px] text-text-2">
        <span :id="`${id}-label`">Level</span>
        <span class="tabular-nums">{{ p.volume }}%</span>
      </div>
      <MpSlider
        :value="Number(p.volume)"
        :label="kind.title"
        :step="5"
        @input="set('volume', $event)"
        @commit="set('volume', $event)"
      />
    </template>

    <div v-else-if="kind.editor === 'seconds'" class="flex items-center justify-between">
      <span class="text-[15px] text-text-2">Seconds</span>
      <div class="flex items-center gap-1" role="group" aria-label="Wait time">
        <button
          type="button"
          class="mp-press flex size-11 items-center justify-center rounded-full bg-surface text-[22px] disabled:opacity-40"
          :disabled="seconds <= 1"
          aria-label="Shorter"
          @click="set('seconds', Math.max(1, seconds - 1))"
        >
          −
        </button>
        <span class="w-14 text-center text-[17px] tabular-nums" aria-live="polite">
          {{ seconds }} s
        </span>
        <button
          type="button"
          class="mp-press flex size-11 items-center justify-center rounded-full bg-surface text-[22px] disabled:opacity-40"
          :disabled="seconds >= 30"
          aria-label="Longer"
          @click="set('seconds', Math.min(30, seconds + 1))"
        >
          +
        </button>
      </div>
    </div>

    <template v-else-if="kind.editor === 'url'">
      <label :for="`${id}-url`" class="text-[14px] text-text-2">Website address</label>
      <input
        :id="`${id}-url`"
        :value="p.url"
        type="url"
        inputmode="url"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        maxlength="2048"
        :class="field"
        :aria-invalid="urlInvalid || undefined"
        :aria-describedby="urlInvalid ? `${id}-url-err` : undefined"
        @input="set('url', ($event.target as HTMLInputElement).value.trim())"
      />
      <p v-if="urlInvalid" :id="`${id}-url-err`" class="text-[13px] text-danger">
        Enter a full address starting with https://
      </p>
    </template>

    <template v-else-if="kind.editor === 'app'">
      <label :for="`${id}-app`" class="text-[14px] text-text-2">App</label>
      <select
        :id="`${id}-app`"
        :value="p.bundleId"
        :class="field"
        @change="set('bundleId', ($event.target as HTMLSelectElement).value)"
      >
        <option value="" disabled>
          {{ c.installed.value ? 'Choose an app' : 'Loading apps…' }}
        </option>
        <option v-for="a in apps" :key="a.bundleId" :value="a.bundleId">{{ a.name }}</option>
      </select>
      <p v-if="c.installedError.value" class="text-[13px] text-danger">
        {{ c.installedError.value }}
      </p>
    </template>

    <template v-else-if="kind.editor === 'outputDevice' || kind.editor === 'inputDevice'">
      <label :for="`${id}-dev`" class="text-[14px] text-text-2">Device</label>
      <select
        :id="`${id}-dev`"
        :value="p.deviceId"
        :class="field"
        @change="set('deviceId', ($event.target as HTMLSelectElement).value)"
      >
        <option value="" disabled>Choose a device</option>
        <option v-for="d in devices" :key="d.id" :value="d.id">{{ d.name }}</option>
      </select>
    </template>

    <MpSegmented
      v-else-if="kind.editor === 'direction'"
      v-model="direction"
      label="Brightness direction"
      :options="[
        { value: 'down', label: 'Down' },
        { value: 'up', label: 'Up' },
      ]"
    />

    <MpSegmented
      v-else-if="kind.editor === 'appearance'"
      v-model="mode"
      label="Appearance"
      :options="[
        { value: 'dark', label: 'Dark' },
        { value: 'light', label: 'Light' },
      ]"
    />

    <MpSegmented
      v-else-if="kind.editor === 'keepAwake'"
      v-model="awake"
      label="Remote Access Mode"
      :options="awakeOptions"
    />
  </div>
</template>
