import type { Ref } from 'vue';

/**
 * Drag to reorder rows of a list by a grip (same feel as Customize): the grabbed row follows the
 * finger 1:1, rows it passes slide out of the way, and on release `commit(from, to)` reorders
 * the data and the row settles into its slot. ArrowUp/ArrowDown on the grip move one place.
 * `list` is the element whose children are the rows.
 */
export function useDragReorder(
  list: Ref<HTMLElement | null>,
  commit: (from: number, to: number) => void,
) {
  const dragging = ref<number | null>(null);
  let rows: HTMLElement[] = [];
  let tops: number[] = [];
  let heights: number[] = [];
  let from = 0;
  let to = 0;
  let startY = 0;
  let dy = 0;

  function down(e: PointerEvent, index: number) {
    if (e.button !== 0 || !list.value) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    rows = Array.from(list.value.children) as HTMLElement[];
    tops = rows.map((r) => r.offsetTop);
    heights = rows.map((r) => r.offsetHeight);
    from = to = index;
    startY = e.clientY;
    dy = 0;
    dragging.value = index;
    for (const r of rows) r.style.transition = 'transform 200ms var(--ease-out)';
    const me = rows[from]!;
    me.style.transition = 'none';
    me.style.zIndex = '1';
  }
  function move(e: PointerEvent) {
    if (dragging.value === null || !rows.length) return;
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
  async function up() {
    if (dragging.value === null || !rows.length) return;
    const me = rows[from]!;
    let slot = 0;
    if (to > from) for (let i = from + 1; i <= to; i++) slot += heights[i]!;
    else for (let i = to; i < from; i++) slot -= heights[i]!;
    for (const r of rows) {
      r.style.transition = 'none';
      r.style.transform = '';
    }
    if (to !== from) {
      commit(from, to);
      await nextTick();
    }
    // The data moved, so the element in the new slot is the one that was dragged (keyed list).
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
  function key(e: KeyboardEvent, index: number, count: number) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const target = index + (e.key === 'ArrowUp' ? -1 : 1);
    if (target < 0 || target >= count) return;
    commit(index, target);
    const el = e.currentTarget as HTMLElement;
    void nextTick(() => el.focus());
  }
  return { dragging, down, move, up, key };
}

/** Returns a copy of `list` with the item at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item!);
  return out;
}
