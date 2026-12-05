<script setup lang="ts">
import type { Spring } from '~/utils/spring';
/**
 * Bottom sheet. Slides up from the bottom and leaves the same way (iOS drawer curve). It can be
 * swiped down to dismiss: while the finger is down the sheet follows it 1:1 (no transition) and
 * the backdrop fades with it; on release it closes on distance or a fast flick, otherwise it
 * snaps back. Escape, backdrop tap and Cancel also close it.
 *
 * `full` makes a near-full-height sheet (the Now Playing player); `panelClass` restyles it.
 */
const props = defineProps<{
  open: boolean;
  title: string;
  description?: string;
  hideHeader?: boolean;
  full?: boolean;
  panelClass?: string;
}>();
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement | null>(null);
const scrim = ref<HTMLElement | null>(null);
let lastFocus: HTMLElement | null = null;

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close');
}
watch(
  () => props.open,
  async (o) => {
    if (o) {
      lastFocus = document.activeElement as HTMLElement | null;
      document.addEventListener('keydown', onKey);
      await nextTick();
      panel.value?.querySelector<HTMLElement>('[data-autofocus], button')?.focus({
        preventScroll: true,
      });
    } else {
      document.removeEventListener('keydown', onKey);
      lastFocus?.focus?.({ preventScroll: true });
    }
  },
);
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));

// ---- Swipe down to dismiss (touch) ------------------------------------------
let startY = 0;
let dy = 0;
let dragging = false;
let samples: Array<{ y: number; t: number }> = [];
let snapBack: Spring | null = null;

function setDrag(y: number) {
  const el = panel.value;
  if (!el) return;
  // Upward pulls meet resistance (rubber band); downward follows the finger exactly.
  const shown = y < 0 ? y * 0.2 : y;
  el.style.transform = `translateY(${shown}px)`;
  if (scrim.value)
    scrim.value.style.opacity = String(Math.max(0, 1 - Math.max(0, y) / el.offsetHeight));
}
function onTouchStart(e: TouchEvent) {
  const el = panel.value;
  const target = e.target as HTMLElement;
  if (!el || e.touches.length !== 1) return;
  // Sliders, inputs and anything marked no-drag keep their own gestures.
  if (target.closest('[data-no-drag], input, textarea, [role="slider"]')) return;
  startY = e.touches[0]!.clientY;
  dy = 0;
  dragging = false;
  samples = [{ y: startY, t: e.timeStamp }];
  if (snapBack?.moving) {
    // Caught mid-snap: keep following from where the sheet is now (interruptible).
    const at = snapBack.value;
    snapBack.stop();
    dragging = true;
    dy = at;
    startY -= at;
    el.style.transition = 'none';
  }
}
function onTouchMove(e: TouchEvent) {
  const el = panel.value;
  if (!el || !samples.length) return;
  const y = e.touches[0]!.clientY;
  const d = y - startY;
  if (!dragging) {
    // Start only on a downward pull while the sheet's content is scrolled to the top.
    if (d < 6 || el.scrollTop > 0) return;
    dragging = true;
    startY = y;
    el.style.transition = 'none';
    if (scrim.value) scrim.value.style.transition = 'none';
  }
  e.preventDefault();
  dy = y - startY;
  samples.push({ y, t: e.timeStamp });
  if (samples.length > 6) samples.shift();
  setDrag(dy);
}
function onTouchEnd() {
  const el = panel.value;
  if (!el || !dragging) return (samples = []);
  dragging = false;
  const first = samples[0]!;
  const last = samples[samples.length - 1]!;
  const velocity = ((last.y - first.y) / Math.max(1, last.t - first.t)) * 1000; // px per s
  samples = [];
  if (scrim.value) scrim.value.style.transition = '';
  // Decide from where the flick would carry the sheet, not just where the finger let go.
  const h = el.offsetHeight;
  if (dy + project(velocity, 0.99) > h * 0.4 || velocity > 900) {
    // Leave from here at the finger's speed: the remaining distance at that velocity, clamped.
    const ms = Math.round(Math.min(320, Math.max(140, ((h - dy) / Math.max(velocity, 1)) * 1000)));
    el.style.setProperty('--sheet-leave', `${ms}ms`);
    el.style.transition = '';
    emit('close');
  } else {
    // Snap back with the finger's velocity handed to a spring (no seam between drag and motion).
    el.style.transition = 'none';
    snapBack?.stop();
    snapBack = createSpring(dy, {
      response: 0.3,
      damping: 0.85,
      onUpdate: (y) => setDrag(y),
      onRest: () => {
        el.style.transform = '';
        el.style.transition = '';
        if (scrim.value) scrim.value.style.opacity = '';
      },
    });
    snapBack.to(0, velocity);
  }
}
function afterLeave() {
  snapBack?.stop();
  if (panel.value) {
    panel.value.style.transform = '';
    panel.value.style.removeProperty('--sheet-leave');
  }
  if (scrim.value) scrim.value.style.opacity = '';
}
</script>

<template>
  <Teleport to="body">
    <Transition name="mp-scrim">
      <div
        v-if="open"
        ref="scrim"
        class="fixed inset-0 z-40 bg-scrim"
        aria-hidden="true"
        @click="emit('close')"
      />
    </Transition>
    <Transition name="mp-sheet" @after-leave="afterLeave">
      <div
        v-if="open"
        ref="panel"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        class="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md overflow-y-auto overscroll-contain rounded-t-sheet shadow-2xl"
        :class="[
          full ? 'top-[max(0.5rem,env(safe-area-inset-top))]' : 'max-h-[90dvh]',
          panelClass ?? 'bg-surface px-5 pt-2',
        ]"
        :style="{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }"
        @touchstart.passive="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
      >
        <div
          class="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-border"
          :class="full ? 'mt-2' : ''"
          aria-hidden="true"
        />
        <template v-if="!hideHeader">
          <h2 class="text-[20px] font-semibold tracking-tight">{{ title }}</h2>
          <p v-if="description" class="mt-1 text-[15px] leading-snug text-text-2">
            {{ description }}
          </p>
        </template>
        <div :class="hideHeader ? '' : 'mt-4'">
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style>
.mp-scrim-enter-active {
  transition: opacity 240ms var(--ease-out);
}
.mp-scrim-leave-active {
  transition: opacity 200ms var(--ease-out);
}
.mp-scrim-enter-from,
.mp-scrim-leave-to {
  opacity: 0 !important;
}
.mp-sheet-enter-active {
  transition: transform 460ms var(--ease-drawer);
}
.mp-sheet-leave-active {
  transition: transform var(--sheet-leave, 280ms) var(--ease-drawer) !important;
}
.mp-sheet-enter-from,
.mp-sheet-leave-to {
  transform: translateY(100%) !important;
}
@media (prefers-reduced-motion: reduce) {
  .mp-sheet-enter-active,
  .mp-sheet-leave-active {
    transition: opacity 160ms var(--ease-out) !important;
  }
  .mp-sheet-enter-from,
  .mp-sheet-leave-to {
    transform: none !important;
    opacity: 0;
  }
}
</style>
