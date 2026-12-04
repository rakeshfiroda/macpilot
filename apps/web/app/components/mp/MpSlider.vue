<script setup lang="ts">
/**
 * Large Control Centre style slider. Tracks the finger 1:1 with pointer capture and only
 * animates transform. Emits `input` while dragging and `commit` on release; the value shown
 * comes from the parent (local while dragging, then the Mac's confirmed value).
 */
const props = withDefaults(
  defineProps<{
    value: number | null;
    label: string;
    disabled?: boolean;
    dimmed?: boolean;
    step?: number;
  }>(),
  { disabled: false, dimmed: false, step: 5 },
);
const emit = defineEmits<{ input: [number]; commit: [number] }>();

const track = ref<HTMLElement | null>(null);
const dragging = ref(false);
let rect: DOMRect | null = null;
let startX = 0;
let startValue = 0;
let moved = false;

const shown = computed(() => Math.min(100, Math.max(0, props.value ?? 0)));

function valueAt(clientX: number) {
  if (!rect) return shown.value;
  // Relative drag (like iOS): a tap does not jump, a drag moves from where you are.
  const delta = ((clientX - startX) / rect.width) * 100;
  return Math.round(Math.min(100, Math.max(0, startValue + delta)));
}

function down(e: PointerEvent) {
  if (props.disabled || !track.value) return;
  track.value.setPointerCapture(e.pointerId);
  rect = track.value.getBoundingClientRect();
  startX = e.clientX;
  startValue = shown.value;
  moved = false;
  dragging.value = true;
}
function move(e: PointerEvent) {
  if (!dragging.value) return;
  if (Math.abs(e.clientX - startX) > 2) moved = true;
  if (moved) emit('input', valueAt(e.clientX));
}
function up(e: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  if (moved) emit('commit', valueAt(e.clientX));
  else if (rect) {
    // A tap sets the value at the tapped position.
    const v = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    emit('commit', Math.min(100, Math.max(0, v)));
  }
  rect = null;
}
function key(e: KeyboardEvent) {
  if (props.disabled) return;
  const map: Record<string, number> = {
    ArrowRight: props.step,
    ArrowUp: props.step,
    ArrowLeft: -props.step,
    ArrowDown: -props.step,
    PageUp: 10,
    PageDown: -10,
  };
  let next: number | null = null;
  if (e.key in map) next = shown.value + map[e.key]!;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = 100;
  if (next === null) return;
  e.preventDefault();
  emit('commit', Math.min(100, Math.max(0, next)));
}
</script>

<template>
  <div
    ref="track"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="value ?? undefined"
    :aria-valuetext="value === null ? 'Unknown' : `${value}%`"
    :aria-disabled="disabled || undefined"
    class="relative h-14 w-full touch-none select-none overflow-hidden rounded-2xl bg-surface-2 outline-none transition-[opacity,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :class="[
      disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
      dragging ? 'scale-[1.015]' : '',
    ]"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @keydown="key"
  >
    <div
      class="absolute inset-0 origin-left will-change-transform"
      :class="[
        dimmed ? 'bg-text-3' : 'bg-text',
        dragging ? '' : 'transition-transform duration-200 ease-out',
      ]"
      :style="{ transform: `scaleX(${shown / 100})` }"
      aria-hidden="true"
    />
    <div
      class="pointer-events-none absolute inset-y-0 left-4 flex items-center text-bg mix-blend-difference"
      aria-hidden="true"
    >
      <slot name="icon" />
    </div>
  </div>
</template>
