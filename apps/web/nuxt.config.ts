import tailwindcss from '@tailwindcss/vite';

// Applies the saved appearance before first paint (see app/composables/useAppearance.ts).
const APPEARANCE_BOOT = `try{var a=localStorage.getItem('mp:appearance');if(a!=='light'&&a!=='system')a='dark';var d=document.documentElement;d.classList.toggle('dark',a==='dark');d.classList.toggle('light',a==='light');if(a!=='system'){var c=a==='dark'?'#0b0b0f':'#f2f2f7';document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.content=c})}}catch(e){document.documentElement.classList.add('dark')}`;

// This build's identity, shown in the app and returned by /api/v1/version so the app can tell
// when a newer one is live. The commit comes from Vercel (or CI); local builds say "local".
const BUILD = {
  sha: (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? 'local').slice(0, 7),
  time: new Date().toISOString(),
};
const BUILD_JSON = JSON.stringify(BUILD);

// Security headers (incl. CSP) are set by server/middleware/security-headers.ts.

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  sourcemap: { client: false },
  vite: { plugins: [tailwindcss()], define: { __MP_BUILD__: BUILD_JSON } },
  typescript: { strict: true, typeCheck: false },
  runtimeConfig: {
    // Server-only secrets (set as NUXT_* environment variables on Vercel).
    databaseUrl: '',
    ablyApiKey: '',
    supabaseJwtIssuer: '',
    // Web Push: signs notifications (NUXT_VAPID_PRIVATE_KEY). Never sent to the browser.
    vapidPrivateKey: '',
    // The live build, for /api/v1/version (the app has its own copy compiled in).
    build: BUILD,
    public: {
      supabaseUrl: '',
      supabaseAnonKey: '',
      appUrl: 'http://localhost:3000',
      // Web Push public key (NUXT_PUBLIC_VAPID_PUBLIC_KEY): phones subscribe with it.
      vapidPublicKey: '',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'MacPilot',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#0b0b0f', media: '(prefers-color-scheme: dark)' },
        { name: 'theme-color', content: '#f2f2f7', media: '(prefers-color-scheme: light)' },
        { name: 'color-scheme', content: 'dark light' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'MacPilot' },
      ],
      script: [{ innerHTML: APPEARANCE_BOOT, tagPosition: 'bodyClose' }],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },
  routeRules: {
    '/api/**': { headers: { 'Cache-Control': 'no-store' } },
  },
  nitro: {
    preset: process.env.NITRO_PRESET ?? (process.env.VERCEL ? 'vercel' : 'node-server'),
    // Never pin a browser to one deployment. With Vercel's Skew Protection on, Nitro would set an
    // HttpOnly `__vdpl` cookie on every page load; the pinned (old) deployment keeps renewing it,
    // so the phone never sees a newer build and the app can't clear it. Our service worker
    // handles version changes instead.
    vercel: { skewProtection: false },
  },
});
