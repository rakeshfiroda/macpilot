import { setResponseHeaders } from 'h3';

let cached: Record<string, string> | null = null;

function headers(): Record<string, string> {
  if (cached) return cached;
  const cfg = useRuntimeConfig();
  let supabase = '';
  try {
    const u = new URL(cfg.public.supabaseUrl);
    supabase = `${u.origin} ${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`;
  } catch {
    /* not configured */
  }
  // Ably endpoints used by ably-js (primary + fallback hosts).
  const ably =
    'https://*.ably.io wss://*.ably.io https://*.ably-realtime.com wss://*.ably-realtime.com https://*.ably.net wss://*.ably.net';
  const csp = [
    "default-src 'self'",
    // Nuxt's SPA shell includes a small inline bootstrap script.
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    // Album artwork from YouTube Music's image hosts (loaded with no referrer).
    "img-src 'self' data: blob: https://lh3.googleusercontent.com https://yt3.googleusercontent.com https://yt3.ggpht.com https://i.ytimg.com",
    "font-src 'self'",
    `connect-src 'self' ${supabase} ${ably}`.replace(/\s+/g, ' '),
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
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
