<script setup lang="ts">
/** Phone-width column; the Control dashboard widens to two columns on tablets and desktops. */
const route = useRoute();
const wide = computed(() => /^\/devices\/[^/]+\/?$/.test(route.path));
</script>

<template>
  <div
    class="mx-auto min-h-dvh w-full px-5 pb-10 transition-[max-width] duration-300"
    :class="wide ? 'max-w-md md:max-w-3xl' : 'max-w-md md:max-w-xl'"
  >
    <slot />
  </div>
</template>
