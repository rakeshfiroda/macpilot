<script setup lang="ts">
/**
 * Large Control Centre style slider.
 * - The fill is driven by an interruptible spring: 1:1 with the finger while dragging, and any
 *   other change (a tap, the arrow keys, the Mac's own volume keys) glides from where the fill is
 *   now, so it never restarts or jumps.
 * - The track grows a little while held and rubber-bands past 0 and 100, then settles back.
 * - With `level` it draws a speaker/mic icon that follows the level.
 * Emits `input` while dragging and `commit` on release; the value shown comes from the parent
 * (held locally until the Mac confirms, see HeldValue).
 */
const props = withDefaults(
  defineProps<{
    value: number | null;
    label: string;
    disabled?: boolean;
    dimmed?: boolean;
    step?: number;
    level?: 'speaker' | 'mic';
  }>(),
  { disabled: false, dimmed: false, step: 5, level: undefined },
);
const emit = defineEmits<{ input: [number]; commit: [number] }>();

const track = ref<HTMLElement | null>(null);
const fill = ref<HTMLElement | null>(null);
const dragging = ref(false);
const shownRounded = ref(Math.round(props.value ?? 0));
let rect: DOMRect | null = null;
let startX = 0;
let startValue = 0;
let moved = false;
let atEdge = false;

const clamp = (v: number) => Math.min(100, Math.max(0, v));
const target = () => clamp(props.value ?? 0);

// ---- Springs: fill level, press growth, edge stretch ------------------------------
const fillSpring = createSpring(target(), {
  response: 0.38,
  damping: 1,
  onUpdate(v) {
    if (fill.value) fill.value.style.transform = `scaleX(${clamp(v) / 100})`;
    const r = Math.round(clamp(v));
    if (r !== shownRounded.value) shownRounded.value = r;
  },
});
let grow = 0;
let stretch = 0; // px past an edge, after rubber band (signed: + past 100, - past 0)
function paintTrack() {
  const el = track.value;
  if (!el) return;
  const w = el.offsetWidth || 1;
  const sx = 1 + grow * 0.04 + Math.abs(stretch) / w;
  const sy = 1 + grow * 0.1 - Math.abs(stretch) / w / 3; // thins a touch as it stretches
  el.style.transformOrigin = stretch > 0 ? 'left center' : stretch < 0 ? 'right center' : 'center';
  el.style.transform = grow || stretch ? `scale(${sx}, ${sy})` : '';
}
const growSpring = createSpring(0, {
  response: 0.3,
  damping: 0.75,
  onUpdate: (g) => ((grow = g), paintTrack()),
});
const stretchSpring = createSpring(0, {
  response: 0.35,
  damping: 0.8,
  onUpdate: (s) => ((stretch = s), paintTrack()),
});
onMounted(() => fillSpring.jump(target()));
onBeforeUnmount(() => (fillSpring.stop(), growSpring.stop(), stretchSpring.stop()));

// The Mac's value (or the held one) glides in unless the finger is on the slider.
watch(
  () => props.value,
  () => !dragging.value && fillSpring.to(target()),
);

// ---- Pointer -------------------------------------------------------------------
function rawAt(clientX: number) {
  if (!rect) return target();
  // Relative drag (like iOS): a tap does not jump, a drag moves from where you are.
  return startValue + ((clientX - startX) / rect.width) * 100;
}
function down(e: PointerEvent) {
  if (props.disabled || !track.value) return;
  track.value.setPointerCapture(e.pointerId);
  rect = track.value.getBoundingClientRect();
  startX = e.clientX;
  startValue = clamp(fillSpring.value); // grab from what is on screen, even mid-glide
  moved = false;
  atEdge = false;
  dragging.value = true;
  if (!prefersReducedMotion()) growSpring.to(1);
}
function move(e: PointerEvent) {
  if (!dragging.value || !rect) return;
  if (!moved && Math.abs(e.clientX - startX) > 2) moved = true;
  if (!moved) return;
  const raw = rawAt(e.clientX);
  const v = clamp(raw);
  fillSpring.jump(v);
  // Past an edge: stretch with progressive resistance instead of a hard stop.
  if (!prefersReducedMotion()) {
    const overPx = ((raw - v) / 100) * rect.width;
    stretchSpring.jump(rubberband(overPx, rect.width));
  }
  const edge = v === 0 || v === 100;
  if (edge && !atEdge) navigator.vibrate?.(8);
  atEdge = edge;
  emit('input', Math.round(v));
}
function up(e: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  growSpring.to(0);
  stretchSpring.to(0);
  if (moved) {
    emit('commit', Math.round(clamp(rawAt(e.clientX))));
  } else if (rect) {
    // A tap sets the value at the tapped position; the fill glides there.
    const v = Math.round(clamp(((e.clientX - rect.left) / rect.width) * 100));
    fillSpring.to(v);
    emit('commit', v);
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
  if (e.key in map) next = target() + map[e.key]!;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = 100;
  if (next === null) return;
  e.preventDefault();
  const v = clamp(next);
  fillSpring.to(v);
  emit('commit', v);
}

const levelIcon = computed(() => {
  if (props.level === 'mic') return props.dimmed ? 'mic-off' : 'mic';
  if (props.level !== 'speaker') return null;
  const v = shownRounded.value;
  if (props.dimmed) return 'speaker-off';
  return v === 0 ? 'speaker-zero' : v < 34 ? 'speaker-low' : 'speaker';
});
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
    class="relative h-14 w-full touch-none overflow-hidden rounded-2xl bg-surface-2 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    :class="[
      disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
      'transition-opacity duration-200',
    ]"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @keydown="key"
  >
    <div
      ref="fill"
      class="absolute inset-0 origin-left transition-colors duration-200"
      :class="dimmed ? 'bg-text-3' : 'bg-text'"
      aria-hidden="true"
    />
    <div
      class="pointer-events-none absolute inset-y-0 left-4 flex items-center text-bg mix-blend-difference"
      aria-hidden="true"
    >
      <span v-if="levelIcon" class="relative grid size-6 place-items-center">
        <Transition name="mp-icon">
          <MpIcon
            :key="levelIcon"
            :name="levelIcon"
            size="size-6"
            class="col-start-1 row-start-1"
          />
        </Transition>
      </span>
      <slot v-else name="icon" />
    </div>
  </div>
</template>
