import type { H3Event } from 'h3';
import type { Clock, RealtimeTokenIssuer, Store } from '../application/ports';
import { AppError } from '../domain/errors';
import { AblyTokenIssuer } from '../infrastructure/ablyTokens';
import { PgStore } from '../infrastructure/pgStore';
import { SupabaseAuthVerifier } from '../infrastructure/supabaseAuth';

export interface Deps {
  store: Store;
  clock: Clock;
  tokens: RealtimeTokenIssuer;
  auth: SupabaseAuthVerifier;
  appUrl: string;
}

let cached: Deps | null = null;

/** Lazily wires adapters from runtime config. Missing configuration is reported, not hidden. */
export function useDeps(event: H3Event): Deps {
  if (cached) return cached;
  const cfg = useRuntimeConfig(event);
  const missing = [
    !cfg.databaseUrl && 'NUXT_DATABASE_URL',
    !cfg.ablyApiKey && 'NUXT_ABLY_API_KEY',
    !cfg.public.supabaseUrl && 'NUXT_PUBLIC_SUPABASE_URL',
  ].filter(Boolean);
  if (missing.length) {
    console.error(`[macpilot] server not configured, missing: ${missing.join(', ')}`);
    throw new AppError('SERVICE_UNAVAILABLE', 'The server is not configured yet.', true);
  }
  cached = {
    store: PgStore.connect(cfg.databaseUrl),
    clock: { now: () => new Date() },
    tokens: new AblyTokenIssuer(cfg.ablyApiKey),
    auth: new SupabaseAuthVerifier(cfg.supabaseJwtIssuer || cfg.public.supabaseUrl),
    appUrl: cfg.public.appUrl.replace(/\/+$/, ''),
  };
  return cached;
}
