<script setup lang="ts">
/**
 * Step log: what the app and its service worker did last on this phone, to send when a screen
 * hangs. Open without signing in. No personal data (paths have ids removed).
 */
</script>

<template>
  <main class="pb-10">
    <AppHeader title="Step log" back="/" />
    <p class="mb-4 text-[15px] leading-snug text-text-2">
      What MacPilot did last on this phone. Nothing here is sent anywhere: copy it and send it if a
      screen doesn't open.
    </p>
    <MpStepLog clearable />
  </main>
</template>
