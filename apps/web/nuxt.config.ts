import tailwindcss from '@tailwindcss/vite';

// Content-Security-Policy for every response. Protocol validators are precompiled
// (no eval), so 'unsafe-eval' is not needed. Nuxt injects one inline payload script,
// hence 'unsafe-inline' for scripts is avoided by hashing at build time in Phase 4;
// until then inline is allowed only for the Nuxt payload (documented in SECURITY.md).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.ably.io wss://*.ably.io https://*.ably-realtime.com wss://*.ably-realtime.com https://*.ably.net wss://*.ably.net",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = {
  'Content-Security-Policy': csp,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  typescript: { strict: true, typeCheck: false },
  runtimeConfig: {
    // Server-only secrets (set as NUXT_* environment variables on Vercel).
    databaseUrl: '',
    ablyApiKey: '',
    supabaseJwtIssuer: '',
    public: {
      supabaseUrl: '',
      supabaseAnonKey: '',
      appUrl: 'http://localhost:3000',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en', class: 'dark' },
      title: 'MacPilot',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#0b0b0f' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'MacPilot' },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },
  routeRules: {
    '/**': { headers: securityHeaders },
    '/api/**': { headers: { ...securityHeaders, 'Cache-Control': 'no-store' } },
  },
  nitro: { preset: process.env.NITRO_PRESET ?? (process.env.VERCEL ? 'vercel' : 'node-server') },
});
