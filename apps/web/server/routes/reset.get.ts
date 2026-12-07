import { setResponseHeaders } from 'h3';

/**
 * A repair page that needs nothing from the app build: it removes this site's service worker and
 * its saved files, then opens the app. For a browser stuck on an old copy of the app (its build
 * files gone). Sign-in and settings are kept: only the worker and its caches are removed.
 */
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Repairing MacPilot</title>
<style>body{font:16px -apple-system,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0b0b0f;color:#f2f2f5}@media (prefers-color-scheme:light){body{background:#f5f5f7;color:#111}}p{opacity:.75}</style>
</head><body><main><h1>Repairing MacPilot…</h1><p id="s">Removing the old saved copy of the app.</p></main>
<script>
(async () => {
  const s = document.getElementById('s');
  try {
    if ('serviceWorker' in navigator)
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (self.caches) for (const k of await caches.keys()) await caches.delete(k);
    s.textContent = 'Done. Opening MacPilot…';
  } catch (e) {
    s.textContent = 'Could not remove everything (' + (e && e.message) + '). Opening MacPilot…';
  }
  setTimeout(() => location.replace('/'), 600);
})();
</script></body></html>`;

// Its one inline script is allowed by hash, like the app's pages (server/plugins/csp.ts).
let policy: string | null = null;

export default defineEventHandler((event) => {
  policy ??= contentSecurityPolicy(
    String(useRuntimeConfig().public.supabaseUrl ?? ''),
    inlineScriptHashes(PAGE),
  );
  setResponseHeaders(event, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': policy,
    // Also drop this site's HTTP cache where the browser supports it (keeps cookies and storage).
    'Clear-Site-Data': '"cache"',
    // Drop a Vercel deployment pin (Skew Protection cookie) so the newest build is served.
    'Set-Cookie': '__vdpl=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax',
  });
  return PAGE;
});
