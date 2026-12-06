/** Records app steps and errors in the on-phone step log (see utils/diag.ts and /diag). */
export default defineNuxtPlugin({
  name: 'mp-diag',
  enforce: 'pre',
  setup(nuxtApp) {
    crumb(`start ${maskPath(location.pathname)} · ${navigator.userAgent.slice(0, 160)}`);
    const beat = () => {
      try {
        localStorage.setItem(DIAG_BEAT_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
    };
    beat();
    setInterval(beat, 1000);
    window.addEventListener('error', (e) =>
      crumb(
        `error ${e.message} @ ${(e.filename || '').replace(location.origin, '')}:${e.lineno}:${e.colno}`,
      ),
    );
    window.addEventListener('unhandledrejection', (e) =>
      crumb(`rejection ${describeError(e.reason)}${stackFrame(e.reason)}`),
    );
    const router = useRouter();
    router.beforeEach((to, from) => {
      crumb(`go ${maskPath(from.path)} → ${maskPath(to.path)}`);
    });
    router.afterEach((to, _from, failure) => {
      crumb(`went ${maskPath(to.path)}${failure ? ` (failure ${String(failure.type)})` : ''}`);
    });
    router.onError((e) => crumb(`router error ${describeError(e)}${stackFrame(e)}`));
    nuxtApp.hook('page:start', () => crumb('page:start'));
    nuxtApp.hook('page:finish', () => crumb('page:finish'));
    nuxtApp.hook('app:chunkError', ({ error }) => crumb(`chunk error ${describeError(error)}`));
    nuxtApp.hook('vue:error', (e, _i, info) =>
      crumb(`vue error ${describeError(e)} (${String(info ?? '')})${stackFrame(e)}`),
    );
  },
});
