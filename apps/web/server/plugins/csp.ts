import { setResponseHeader } from 'h3';

/**
 * Allows exactly the inline scripts of each page (Nuxt's import map and runtime config, and the
 * appearance script that runs before first paint) by their hash, replacing 'unsafe-inline'.
 * The config script depends on the server's environment, so hashes are worked out per page.
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html, { event }) => {
    const all = [...html.head, ...html.bodyPrepend, ...html.body, ...html.bodyAppend].join('\n');
    const policy = contentSecurityPolicy(
      String(useRuntimeConfig().public.supabaseUrl ?? ''),
      inlineScriptHashes(all),
    );
    setResponseHeader(event, 'Content-Security-Policy', policy);
  });
});
