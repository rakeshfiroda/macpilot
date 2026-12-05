import { setResponseHeaders } from 'h3';

/**
 * The service worker, versioned by the build so each deploy installs a fresh cache.
 *
 * What it caches (never an HTML page under `/_nuxt/`): the app shell (`/`), the hashed `/_nuxt/` files, icons and the manifest. What it
 * never touches: `/api/*`, anything that is not a GET, and other origins (Supabase, Ably). So no
 * session, token, command or device data is ever stored by the worker.
 */
function workerSource(version: string): string {
  return `'use strict';
const VERSION = ${JSON.stringify(version)};
const CACHE = 'mp-shell-v2-' + VERSION;
const STATIC = ['/manifest.webmanifest', '/icon.svg', '/icon-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const res = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error('shell unavailable');
    const html = await res.clone().text();
    const assets = new Set(STATIC);
    for (const m of html.matchAll(/["'](\\/_nuxt\\/[^"'?#]+)["']/g)) assets.add(m[1]);
    await cache.put('/', res);
    for (const a of assets) {
      const r = await fetch(a, { cache: 'no-store', credentials: 'same-origin' });
      const type = r.headers.get('content-type') || '';
      if (!r.ok || (a.startsWith('/_nuxt/') && type.includes('text/html'))) throw new Error('asset unavailable: ' + a);
      await cache.put(a, r);
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys())
      if (key.startsWith('mp-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    // Network first so a deploy is picked up; the cached shell when offline.
    event.respondWith(fetch(req).catch(async () => (await caches.match('/', { cacheName: CACHE })) || Response.error()));
    return;
  }
  if (url.pathname.startsWith('/_nuxt/') || STATIC.includes(url.pathname)) {
    // Hashed build files never change: cache first, filled on first use.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      // Only real build files are kept: never an HTML page served in place of a missing file.
      const type = res.headers.get('content-type') || '';
      if (res.ok && res.type === 'basic' && !type.includes('text/html')) await cache.put(req, res.clone());
      return res;
    })());
  }
});
`;
}

let cached: { version: string; body: string } | null = null;

export default defineEventHandler((event) => {
  const version = String(useRuntimeConfig().app.buildId ?? 'dev');
  if (cached?.version !== version) cached = { version, body: workerSource(version) };
  setResponseHeaders(event, {
    'Content-Type': 'application/javascript; charset=utf-8',
    // The browser must always see a new deploy's worker.
    'Cache-Control': 'no-cache, max-age=0',
  });
  return cached.body;
});
