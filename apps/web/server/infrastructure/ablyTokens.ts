import { createHttpClient, type PubSubHttpClient } from '@ably/pubsub-server';
import type { RealtimeTokenIssuer } from '../application/ports';

/**
 * Issues Ably TokenRequests (signed locally with the server-only API key, no network
 * round trip). Clients exchange them with Ably for a short-lived token; the API key
 * itself never leaves the server. The tokens carry no client-type claim, so the clients that
 * use them connect as devices (the Mac agent and the phone both run on end-user devices).
 */
export class AblyTokenIssuer implements RealtimeTokenIssuer {
  private readonly rest: PubSubHttpClient;
  constructor(apiKey: string) {
    this.rest = createHttpClient({ key: apiKey, queryTime: false });
  }
  issue(clientId: string, capability: Record<string, string[]>, ttlMs: number) {
    return this.rest.auth.createTokenRequest({
      clientId,
      capability: JSON.stringify(capability),
      ttl: ttlMs,
    });
  }
}
