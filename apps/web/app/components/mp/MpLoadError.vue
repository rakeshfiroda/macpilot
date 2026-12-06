<script setup lang="ts">
/** Full-screen notice when a screen could not load (see plugins/loadError). */
const failure = useLoadFailure();
const busy = ref(false);
watch(failure, (f) => f && crumb(`notice: ${f.title}: ${maskPath(f.detail)}`));
async function reload() {
  if (!failure.value) return;
  busy.value = true;
  await reloadFresh(failure.value.path);
}
function home() {
  failure.value = null;
  window.location.assign('/');
}
</script>

<template>
  <Transition name="mp-scrim">
    <div
      v-if="failure"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-bg/95 px-6 backdrop-blur-xl"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="load-error-title"
      aria-describedby="load-error-detail"
    >
      <MpLoadErrorCard
        :title="failure.title"
        :detail="failure.detail"
        :busy="busy"
        @reload="reload"
        @home="home"
      />
    </div>
  </Transition>
</template>
