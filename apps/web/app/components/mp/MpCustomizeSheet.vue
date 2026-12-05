<script setup lang="ts">
/** Show, hide and reorder the Control tab's widgets. Changes apply immediately and are saved. */
import { WIDGET_INFO, moveWidget, type WidgetId } from '~/utils/prefs';

const props = defineProps<{
  open: boolean;
  deviceId: string;
  unsupported: ReadonlySet<WidgetId>;
}>();
const emit = defineEmits<{ close: [] }>();
const { prefs, update } = usePrefs(props.deviceId);

function toggle(id: WidgetId) {
  update((p) => ({
    ...p,
    widgets: p.widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)),
  }));
}
function move(id: WidgetId, by: -1 | 1) {
  update((p) => ({ ...p, widgets: moveWidget(p.widgets, id, by) }));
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
    <TransitionGroup tag="ul" name="mp-move" class="flex flex-col">
      <li
        v-for="(w, i) in prefs.widgets"
        :key="w.id"
        class="flex min-h-14 items-center gap-3 border-b border-border/60 last:border-b-0"
      >
        <button
          role="switch"
          :aria-checked="w.visible"
          :aria-label="`Show ${WIDGET_INFO[w.id].title}`"
          class="mp-press flex size-11 shrink-0 items-center justify-center"
          @click="toggle(w.id)"
        >
          <span
            class="flex size-6 items-center justify-center rounded-full border-2 transition-colors"
            :class="w.visible ? 'border-accent bg-accent text-on-accent' : 'border-border'"
          >
            <MpIcon v-if="w.visible" name="check" size="size-4" />
          </span>
        </button>
        <MpIcon :name="WIDGET_INFO[w.id].icon" class="shrink-0 text-text-2" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[16px]" :class="w.visible ? '' : 'text-text-3'">
            {{ WIDGET_INFO[w.id].title }}
          </p>
          <p v-if="unsupported.has(w.id)" class="text-[13px] text-text-3">
            Not supported on this Mac
          </p>
        </div>
        <div class="flex shrink-0">
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full text-text-2 disabled:opacity-25"
            :disabled="i === 0"
            :aria-label="`Move ${WIDGET_INFO[w.id].title} up`"
            @click="move(w.id, -1)"
          >
            <MpIcon name="up" />
          </button>
          <button
            class="mp-press flex size-11 items-center justify-center rounded-full text-text-2 disabled:opacity-25"
            :disabled="i === prefs.widgets.length - 1"
            :aria-label="`Move ${WIDGET_INFO[w.id].title} down`"
            @click="move(w.id, 1)"
          >
            <MpIcon name="down" />
          </button>
        </div>
      </li>
    </TransitionGroup>
    <button
      role="switch"
      :aria-checked="prefs.hideUnsupported"
      class="mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 text-left"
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
