import { setResponseHeaders } from 'h3';

let cached: Record<string, string> | null = null;

function headers(): Record<string, string> {
  if (cached) return cached;
  const cfg = useRuntimeConfig();
  // Pages replace this with one that allows their own inline scripts (server/plugins/csp.ts).
  const csp = contentSecurityPolicy(String(cfg.public.supabaseUrl ?? ''));
  cached = {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
  };
  return cached;
}

/** Paths that set their own caching: hashed build files, the worker and the API. */
const OWN_CACHING = /^\/(_nuxt\/|api\/|sw\.js$)/;

export default defineEventHandler((event) => {
  setResponseHeaders(event, headers());
  // The app page must never be reused from a browser cache: an old copy points at an earlier
  // deploy's build files, which no longer exist, and the app then never starts.
  if (!OWN_CACHING.test(event.path)) {
    setResponseHeaders(event, { 'Cache-Control': 'no-cache, no-store, must-revalidate' });
  }
});
