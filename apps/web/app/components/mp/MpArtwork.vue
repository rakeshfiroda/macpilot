<script setup lang="ts">
/** Album artwork from YouTube Music's image hosts; a music glyph until it loads or if it fails. */
const props = defineProps<{ src: string | null | undefined; size?: string; rounded?: string }>();
const loaded = ref(false);
const failed = ref(false);
watch(
  () => props.src,
  () => {
    loaded.value = false;
    failed.value = false;
  },
);
</script>

<template>
  <div
    class="relative shrink-0 overflow-hidden bg-surface-2"
    :class="[size ?? 'size-12', rounded ?? 'rounded-lg']"
  >
    <div
      class="absolute inset-0 flex items-center justify-center text-text-3 transition-opacity duration-200"
      :class="loaded && !failed ? 'opacity-0' : 'opacity-100'"
      aria-hidden="true"
    >
      <MpIcon name="music" size="size-[40%]" />
    </div>
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      referrerpolicy="no-referrer"
      decoding="async"
      class="absolute inset-0 size-full object-cover transition-opacity duration-300"
      :class="loaded ? 'opacity-100' : 'opacity-0'"
      @load="loaded = true"
      @error="failed = true"
    />
  </div>
</template>
