<script setup lang="ts">
/**
 * Replaces Nuxt's bare "500" page. A screen whose code failed to load (or any other error while
 * starting) gets the same notice as during navigation: the error line and a Reload that fetches
 * fresh files.
 */
import type { NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const busy = ref(false);
const notFound = computed(() => props.error.statusCode === 404);
const title = computed(() =>
  notFound.value ? 'This page does not exist' : "This screen didn't load",
);
const detail = computed(() =>
  `${props.error.statusCode ?? ''} ${props.error.message ?? ''}`.trim().slice(0, 300),
);
async function reload() {
  busy.value = true;
  await reloadFresh(window.location.pathname + window.location.search);
}
const home = () => clearError({ redirect: '/' });
onMounted(() => crumb(`error screen: ${title.value}: ${maskPath(detail.value)}`));
</script>

<template>
  <main
    class="flex min-h-dvh items-center justify-center bg-bg px-6 text-text"
    role="alertdialog"
    aria-labelledby="load-error-title"
    aria-describedby="load-error-detail"
  >
    <MpLoadErrorCard :title="title" :detail="detail" :busy="busy" @reload="reload" @home="home" />
  </main>
</template>
