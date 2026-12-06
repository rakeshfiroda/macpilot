<script setup lang="ts">
/** Show, hide and reorder the Control tab's widgets. Changes apply immediately and are saved. */
import { PINNED_WIDGET, WIDGET_INFO, moveWidget, type WidgetId } from '~/utils/prefs';

const props = defineProps<{
  open: boolean;
  deviceId: string;
  unsupported: ReadonlySet<WidgetId>;
}>();
const emit = defineEmits<{ close: [] }>();
const { prefs, update } = usePrefs(props.deviceId);
/** The reorderable widgets (Scenes is pinned first and shown above the list). */
const movable = computed(() => prefs.value.widgets.filter((w) => w.id !== PINNED_WIDGET));
const scenesVisible = computed(
  () => prefs.value.widgets.find((w) => w.id === PINNED_WIDGET)?.visible !== false,
);

function toggle(id: WidgetId) {
  update((p) => ({
    ...p,
    widgets: p.widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)),
  }));
}
function move(id: WidgetId, by: -1 | 1) {
  update((p) => ({ ...p, widgets: moveWidget(p.widgets, id, by) }));
}
// ---- Drag to reorder (grip) --------------------------------------------------
// The grabbed row follows the finger; rows it passes slide out of the way. On release the order
// is saved and the row settles into its slot. ArrowUp/ArrowDown on the grip do the same.
const listWrap = ref<HTMLElement | null>(null);
const dragging = ref<WidgetId | null>(null);
let rows: HTMLElement[] = [];
let tops: number[] = [];
let heights: number[] = [];
let from = 0;
let to = 0;
let startY = 0;
let dy = 0;

function onGripDown(e: PointerEvent, id: WidgetId, index: number) {
  if (e.button !== 0) return;
  const ul = listWrap.value?.querySelector('ul');
  if (!ul) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  rows = Array.from(ul.children) as HTMLElement[];
  tops = rows.map((r) => r.offsetTop);
  heights = rows.map((r) => r.offsetHeight);
  from = to = index;
  startY = e.clientY;
  dy = 0;
  dragging.value = id;
  for (const r of rows) r.style.transition = 'transform 200ms var(--ease-out)';
  const me = rows[from]!;
  me.style.transition = 'none';
  me.style.zIndex = '1';
}
function onGripMove(e: PointerEvent) {
  if (!dragging.value) return;
  const n = rows.length;
  const min = tops[0]! - tops[from]!;
  const max = tops[n - 1]! + heights[n - 1]! - heights[from]! - tops[from]!;
  dy = Math.min(max, Math.max(min, e.clientY - startY));
  const center = tops[from]! + dy + heights[from]! / 2;
  let t = from;
  for (let i = 0; i < n; i++) if (center > tops[i]! && center < tops[i]! + heights[i]!) t = i;
  to = t;
  const h = heights[from]!;
  rows.forEach((r, i) => {
    if (i === from) r.style.transform = `translateY(${dy}px) scale(1.02)`;
    else if (i > from && i <= to) r.style.transform = `translateY(${-h}px)`;
    else if (i < from && i >= to) r.style.transform = `translateY(${h}px)`;
    else r.style.transform = '';
  });
}
async function onGripUp() {
  const id = dragging.value;
  if (!id) return;
  const me = rows[from]!;
  // Where the slot is, relative to where the row started.
  let slot = 0;
  if (to > from) for (let i = from + 1; i <= to; i++) slot += heights[i]!;
  else for (let i = to; i < from; i++) slot -= heights[i]!;
  for (const r of rows) {
    r.style.transition = 'none';
    r.style.transform = '';
  }
  if (to !== from) {
    update((p) => {
      let w = p.widgets;
      for (let k = 0; k < Math.abs(to - from); k++) w = moveWidget(w, id, to > from ? 1 : -1);
      return { ...p, widgets: w };
    });
    await nextTick();
  }
  // The row is now in its slot: start it from where the finger left it and let it settle.
  me.style.transform = `translateY(${dy - slot}px)`;
  me.getBoundingClientRect();
  me.style.transition = 'transform 220ms var(--ease-out)';
  me.style.transform = '';
  setTimeout(() => {
    me.style.transition = '';
    me.style.zIndex = '';
    dragging.value = null;
  }, 240);
  rows = [];
}
function onGripKey(e: KeyboardEvent, id: WidgetId) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  move(id, e.key === 'ArrowUp' ? -1 : 1);
  const target = e.currentTarget as HTMLElement;
  void nextTick(() => target.focus());
}

function setHide(v: boolean) {
  update((p) => ({ ...p, hideUnsupported: v }));
}
</script>

<template>
  <MpSheet
    :open="open"
    title="Customize"
    description="Choose what the Control tab shows, and in what order."
    @close="emit('close')"
  >
    <!-- Scenes are pinned first on Control: show/hide only. -->
    <div
      class="mb-3 flex min-h-14 items-center gap-3 rounded-[14px] bg-surface-2 pr-3 pl-3"
      data-testid="customize-scenes"
    >
      <span
        class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent"
        aria-hidden="true"
      >
        <MpIcon :name="WIDGET_INFO.scenes.icon" size="size-[18px]" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-[16px]" :class="scenesVisible ? '' : 'text-text-3'">Scenes</p>
        <p class="text-[13px] text-text-3">Always at the top</p>
      </div>
      <button
        role="switch"
        :aria-checked="scenesVisible"
        aria-label="Show Scenes"
        class="shrink-0"
        @click="toggle('scenes')"
      >
        <MpToggle :on="scenesVisible" />
      </button>
    </div>
    <div ref="listWrap">
      <TransitionGroup
        tag="ul"
        :name="dragging ? 'mp-none' : 'mp-move'"
        class="relative flex flex-col overflow-hidden rounded-[14px] bg-surface-2"
      >
        <li
          v-for="(w, i) in movable"
          :key="w.id"
          class="relative flex min-h-14 items-center gap-3 border-b border-border/60 bg-surface-2 pr-3 last:border-b-0"
          :class="dragging === w.id ? 'shadow-[0_8px_24px_rgb(0_0_0/0.35)]' : ''"
        >
          <button
            class="flex h-14 w-11 shrink-0 cursor-grab touch-none items-center justify-center text-text-3 active:cursor-grabbing"
            data-no-drag
            :aria-label="`Reorder ${WIDGET_INFO[w.id].title}. Use the arrow keys to move it.`"
            :aria-description="`Position ${i + 1} of ${movable.length}`"
            @pointerdown="onGripDown($event, w.id, i)"
            @touchstart.prevent
            @touchmove.prevent
            @pointermove="onGripMove"
            @pointerup="onGripUp"
            @pointercancel="onGripUp"
            @keydown="onGripKey($event, w.id)"
          >
            <MpIcon name="grip" size="size-5" />
          </button>
          <span
            class="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent"
            aria-hidden="true"
          >
            <MpIcon :name="WIDGET_INFO[w.id].icon" size="size-[18px]" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[16px]" :class="w.visible ? '' : 'text-text-3'">
              {{ WIDGET_INFO[w.id].title }}
            </p>
            <p v-if="unsupported.has(w.id)" class="text-[13px] text-text-3">
              Not supported on this Mac
            </p>
          </div>
          <button
            role="switch"
            :aria-checked="w.visible"
            :aria-label="`Show ${WIDGET_INFO[w.id].title}`"
            class="shrink-0"
            @click="toggle(w.id)"
          >
            <MpToggle :on="w.visible" />
          </button>
        </li>
      </TransitionGroup>
    </div>
    <button
      role="switch"
      :aria-checked="prefs.hideUnsupported"
      class="mp-press mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 text-left"
      @click="setHide(!prefs.hideUnsupported)"
    >
      <span>
        <span class="block text-[16px]">Hide unsupported controls</span>
        <span class="block text-[13px] text-text-3">Controls this Mac can't use at all</span>
      </span>
      <MpToggle :on="prefs.hideUnsupported" />
    </button>
    <UiButton class="mt-4" variant="secondary" @click="emit('close')">Done</UiButton>
  </MpSheet>
</template>
