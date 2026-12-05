<script setup lang="ts">
/** App icon from the Mac (fetched lazily, once per page), with a letter placeholder. */
const props = withDefaults(defineProps<{ bundleId: string; name: string; large?: boolean }>(), {
  large: false,
});
const c = useDevice();
const el = ref<HTMLElement | null>(null);
let io: IntersectionObserver | null = null;
onMounted(() => {
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        c.wantIcon(props.bundleId);
        io?.disconnect();
      }
    },
    { rootMargin: '120px' },
  );
  if (el.value) io.observe(el.value);
});
onBeforeUnmount(() => io?.disconnect());
const src = computed(() => c.icons[props.bundleId] ?? null);
</script>

<template>
  <span
    ref="el"
    class="relative block shrink-0"
    :class="large ? 'size-[60px]' : 'size-11'"
    aria-hidden="true"
  >
    <span
      class="absolute inset-0 flex items-center justify-center bg-surface-2 font-semibold text-text-2 transition-opacity duration-200"
      :class="[
        src ? 'opacity-0' : 'opacity-100',
        large ? 'rounded-[14px] text-[24px]' : 'rounded-[0.7rem] text-[17px]',
      ]"
      >{{ name.slice(0, 1) }}</span
    >
    <img
      v-if="src"
      :src="src"
      alt=""
      class="absolute inset-0 size-full transition-opacity duration-200"
      decoding="async"
    />
  </span>
</template>
