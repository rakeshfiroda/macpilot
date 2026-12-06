export default defineNuxtPlugin(() => {
  // Knows which build is running and whether a newer one is live (see useAppUpdate).
  startAppUpdate();
  // No worker in development: it would cache the dev server's modules.
  if (import.meta.dev) return;
  startPwa();
});
