import { createHash } from 'node:crypto';

// Ably endpoints used by ably-js (primary + fallback hosts).
const ABLY =
  'https://*.ably.io wss://*.ably.io https://*.ably-realtime.com wss://*.ably-realtime.com https://*.ably.net wss://*.ably.net';

/**
 * The Content-Security-Policy. Scripts may only come from this site, plus the exact inline
 * scripts of the page being served, allowed by their SHA-256 hash (no 'unsafe-inline').
 */
export function contentSecurityPolicy(supabaseUrl: string, scriptHashes: string[] = []): string {
  let supabase = '';
  try {
    const u = new URL(supabaseUrl);
    supabase = `${u.origin} ${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`;
  } catch {
    /* not configured */
  }
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes.map((h) => `'${h}'`)].join(' '),
    // Vue sets inline styles (transforms, sizes); styles can't run code.
    "style-src 'self' 'unsafe-inline'",
    // Album artwork from YouTube Music's image hosts (loaded with no referrer).
    "img-src 'self' data: blob: https://lh3.googleusercontent.com https://yt3.googleusercontent.com https://yt3.ggpht.com https://i.ytimg.com",
    "font-src 'self'",
    `connect-src 'self' ${supabase} ${ABLY}`.replace(/\s+/g, ' '),
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
// Data blocks are never run, so the policy doesn't apply to them.
const DATA_TYPE_RE = /\btype\s*=\s*["']?application\/(?:ld\+)?json/i;

/** 'sha256-…' sources for every inline script in `html` that the browser would run. */
export function inlineScriptHashes(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(SCRIPT_RE)) {
    const attrs = m[1] ?? '';
    const body = m[2] ?? '';
    if (/\bsrc\s*=/i.test(attrs) || DATA_TYPE_RE.test(attrs) || !body) continue;
    out.add(`sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}`);
  }
  return [...out];
}
