import type { H3Event } from 'h3';
import type { Clock, PushSender, RealtimeTokenIssuer, Store } from '../application/ports';
import { AppError } from '../domain/errors';
import { AblyTokenIssuer } from '../infrastructure/ablyTokens';
import { PgStore } from '../infrastructure/pgStore';
import { SupabaseAuthVerifier } from '../infrastructure/supabaseAuth';
import { WebPushSender } from '../infrastructure/webPush';

export interface Deps {
  store: Store;
  clock: Clock;
  tokens: RealtimeTokenIssuer;
  auth: SupabaseAuthVerifier;
  appUrl: string;
  /** null until both VAPID keys are configured; push routes then say so. */
  push: PushSender | null;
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
    push: pushSender(cfg.public.vapidPublicKey, cfg.vapidPrivateKey, cfg.public.appUrl),
  };
  return cached;
}

function pushSender(publicKey: string, privateKey: string, appUrl: string): PushSender | null {
  if (!publicKey || !privateKey) return null;
  // The VAPID subject tells push services who runs this server: the app's https URL.
  const subject = appUrl.startsWith('https://')
    ? appUrl.replace(/\/+$/, '')
    : 'mailto:admin@localhost';
  return new WebPushSender({ subject, publicKey, privateKey });
}
