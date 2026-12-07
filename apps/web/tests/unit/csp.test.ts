import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, inlineScriptHashes } from '../../server/utils/csp';

const sha = (s: string) => `sha256-${createHash('sha256').update(s).digest('base64')}`;

describe('content security policy', () => {
  it('hashes inline scripts that run, and skips external and data scripts', () => {
    const html = [
      '<script type="importmap">{"imports":{"#entry":"/_nuxt/a.js"}}</script>',
      '<script type="module" src="/_nuxt/a.js" crossorigin></script>',
      '<script>window.__NUXT__={};</script>',
      '<script type="application/json" id="__NUXT_DATA__">[1]</script>',
      '<script>window.__NUXT__={};</script>',
    ].join('');
    expect(inlineScriptHashes(html)).toEqual([
      sha('{"imports":{"#entry":"/_nuxt/a.js"}}'),
      sha('window.__NUXT__={};'),
    ]);
  });

  it('never allows inline scripts wholesale', () => {
    const csp = contentSecurityPolicy('https://x.supabase.co', ['sha256-abc=']);
    const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src'));
    expect(scriptSrc).toBe("script-src 'self' 'sha256-abc='");
    expect(csp).toContain("connect-src 'self' https://x.supabase.co wss://x.supabase.co");
    expect(contentSecurityPolicy('')).toContain("script-src 'self';");
  });
});
