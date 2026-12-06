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
const CACHE = 'mp-shell-v3-' + VERSION;
const HEAL_KEY = '/__mp-heal';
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
    // Take over at once. A page stuck on an old copy (its build files gone) runs no code, so it
    // could never ask for this update; open pages that still run are told and show Reload.
    await self.skipWaiting();
  })());
});

const acks = new Set();

/** Reload windows (once per minute at most), e.g. a page whose build files have gone. */
async function reloadWindows(only) {
  const cache = await caches.open(CACHE);
  const last = await cache.match(HEAL_KEY);
  if (last && Date.now() - Number(await last.text()) < 60000) return;
  await cache.put(HEAL_KEY, new Response(String(Date.now())));
  for (const c of await self.clients.matchAll({ type: 'window' })) {
    if (only && !only(c)) continue;
    try { await c.navigate(c.url); } catch (e) { /* not controlled by this worker */ }
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys())
      if (key.startsWith('mp-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
    // Pages whose app is running answer within a few seconds; the others are stuck on an old
    // copy of the page, so they are reloaded into this build.
    const wins = await self.clients.matchAll({ type: 'window' });
    if (!wins.length) return;
    acks.clear();
    for (const c of wins) c.postMessage({ type: 'MP_PING', version: VERSION });
    await new Promise((r) => setTimeout(r, 4000));
    await reloadWindows((c) => !acks.has(c.id));
  })());
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'MP_ALIVE' && event.source) acks.add(event.source.id);
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    // Always the current page from the network (never a browser-cached copy, which can point at
    // an earlier deploy's files); the cached shell when offline.
    event.respondWith((async () => {
      try {
        const res = await fetch(url.href, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' });
        // A navigation can't be answered with a followed redirect, so hand back a plain copy.
        return res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
      } catch (e) {
        return (await caches.match('/', { cacheName: CACHE })) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/_nuxt/') || STATIC.includes(url.pathname)) {
    // Hashed build files never change: cache first, filled on first use.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      // A missing build file means the page in front of it is an old copy: reload it.
      if (res.status === 404 && url.pathname.startsWith('/_nuxt/')) event.waitUntil(reloadWindows());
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
