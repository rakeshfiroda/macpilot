export default defineNuxtPlugin(() => {
  // No worker in development: it would cache the dev server's modules.
  if (import.meta.dev) return;
  startPwa();
});
