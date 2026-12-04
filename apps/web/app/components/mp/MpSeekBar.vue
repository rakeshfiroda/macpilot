<script setup lang="ts">
/**
 * Playback progress with drag-to-seek. Thin at rest, thicker while dragging (Now Playing
 * style). The bar follows the finger; the seek is sent once on release.
 */
const props = defineProps<{
  position: number | null;
  duration: number | null;
  disabled?: boolean;
  pending?: boolean;
}>();
const emit = defineEmits<{ seek: [number] }>();

const track = ref<HTMLElement | null>(null);
const drag = ref<number | null>(null);
let rect: DOMRect | null = null;

const canSeek = computed(() => !props.disabled && !!props.duration);
const shown = computed(() => drag.value ?? props.position ?? 0);
const fraction = computed(() =>
  props.duration ? Math.min(1, Math.max(0, shown.value / props.duration)) : 0,
);

function at(clientX: number) {
  if (!rect || !props.duration) return 0;
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * props.duration;
}
function down(e: PointerEvent) {
  if (!canSeek.value || !track.value) return;
  track.value.setPointerCapture(e.pointerId);
  rect = track.value.getBoundingClientRect();
  drag.value = at(e.clientX);
}
function move(e: PointerEvent) {
  if (drag.value !== null) drag.value = at(e.clientX);
}
function up(e: PointerEvent) {
  if (drag.value === null) return;
  const v = Math.round(at(e.clientX));
  drag.value = null;
  rect = null;
  emit('seek', v);
}
function key(e: KeyboardEvent) {
  if (!canSeek.value) return;
  const step = e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0;
  if (!step) return;
  e.preventDefault();
  emit('seek', Math.round(Math.min(props.duration!, Math.max(0, shown.value + step))));
}
const remaining = computed(() =>
  props.duration != null && props.position != null ? props.duration - shown.value : null,
);
</script>

<template>
  <div>
    <div
      ref="track"
      role="slider"
      :tabindex="canSeek ? 0 : -1"
      aria-label="Playback position"
      aria-valuemin="0"
      :aria-valuemax="duration ?? 0"
      :aria-valuenow="Math.round(shown)"
      :aria-valuetext="`${formatTime(shown)} of ${formatTime(duration)}`"
      :aria-disabled="!canSeek || undefined"
      class="group relative flex h-8 touch-none select-none items-center outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      :class="canSeek ? 'cursor-pointer' : 'cursor-default'"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @keydown="key"
    >
      <div
        class="relative h-1.5 w-full overflow-hidden rounded-full bg-text/15 transition-transform duration-200"
        :class="drag !== null ? 'scale-y-[1.75]' : ''"
      >
        <div
          class="absolute inset-0 origin-left will-change-transform"
          :class="[
            drag !== null ? 'bg-text' : 'bg-text/70',
            pending ? 'animate-pulse' : '',
            drag !== null ? '' : 'transition-transform duration-300 ease-linear',
          ]"
          :style="{ transform: `scaleX(${fraction})` }"
        />
      </div>
    </div>
    <div class="flex justify-between text-[12px] font-medium tabular-nums text-text-3">
      <span>{{ formatTime(position == null ? null : shown) }}</span>
      <span>{{ remaining == null ? '–:––' : `-${formatTime(remaining)}` }}</span>
    </div>
  </div>
</template>
