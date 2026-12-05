/**
 * Shows "This screen didn't load" (MpLoadError) instead of an endless wait when:
 * - a screen's code file fails to download or run (after Nuxt's own single automatic reload);
 * - a navigation is still pending after LOAD_TIMEOUT_MS (a download that never finishes).
 */
export default defineNuxtPlugin((nuxtApp) => {
  const failure = useLoadFailure();
  const router = useRouter();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  router.beforeEach((to) => {
    clear();
    timer = setTimeout(() => {
      failure.value = {
        title: 'This screen is taking too long to load',
        detail: `Still waiting after ${LOAD_TIMEOUT_MS / 1000} s.`,
        path: to.fullPath,
      };
    }, LOAD_TIMEOUT_MS);
  });
  router.afterEach(() => {
    clear();
    failure.value = null;
  });
  router.onError((e, to) => {
    clear();
    failure.value = {
      title: "This screen didn't load",
      detail: describeError(e),
      path: to.fullPath,
    };
  });
  nuxtApp.hook('app:chunkError', ({ error }) => {
    clear();
    failure.value = {
      title: "This screen didn't load",
      detail: describeError(error),
      path: router.currentRoute.value.fullPath,
    };
  });
});
