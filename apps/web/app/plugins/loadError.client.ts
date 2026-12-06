/**
 * Shows "This screen didn't load" (MpLoadError) instead of an endless wait when:
 * - a screen's code file fails to download or run (after Nuxt's own single automatic reload);
 * - a navigation is still pending after LOAD_TIMEOUT_MS (a download that never finishes);
 * - a screen throws while starting or rendering (Nuxt only logs these after startup, which left
 *   the previous screen showing with the new address). Errors inside an MpBoundary are handled
 *   there and never reach this hook.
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
  // A screen whose code has loaded but that never finishes appearing (the address changes and
  // the previous screen stays): Nuxt reports page:start without page:finish.
  let pageTimer: ReturnType<typeof setTimeout> | null = null;
  nuxtApp.hook('page:start', () => {
    if (pageTimer) clearTimeout(pageTimer);
    pageTimer = setTimeout(() => {
      failure.value = {
        title: 'This screen is taking too long to appear',
        detail:
          `Still waiting after ${LOAD_TIMEOUT_MS / 1000} s. Last steps: ${lastCrumbs(4).join(' | ')}`.slice(
            0,
            400,
          ),
        path: router.currentRoute.value.fullPath,
      };
    }, LOAD_TIMEOUT_MS);
  });
  nuxtApp.hook('page:finish', () => {
    if (pageTimer) clearTimeout(pageTimer);
    pageTimer = null;
  });
  nuxtApp.hook('app:chunkError', ({ error }) => {
    clear();
    failure.value = {
      title: "This screen didn't load",
      detail: describeError(error),
      path: router.currentRoute.value.fullPath,
    };
  });
  nuxtApp.hook('vue:error', (error, _instance, info) => {
    console.error('[MacPilot] screen error', info, error);
    // Only errors that stop a screen from appearing: in setup or while rendering (Vue names
    // them in development, and gives error-reference codes 0 and 1 in production builds).
    if (!blocksScreen(String(info ?? ''))) return;
    clear();
    failure.value = {
      title: "This screen didn't load",
      detail: `${describeError(error)}${info ? ` (${info})` : ''}${stackFrame(error)}`.slice(
        0,
        400,
      ),
      path: router.currentRoute.value.fullPath,
    };
  });
});
