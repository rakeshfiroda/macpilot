<script setup lang="ts">
// The More tab became Settings; keep old links and Home Screen shortcuts working.
const route = useRoute();
await navigateTo(`/devices/${route.params.id}/settings`, { replace: true });
</script>

<template>
  <div />
</template>
