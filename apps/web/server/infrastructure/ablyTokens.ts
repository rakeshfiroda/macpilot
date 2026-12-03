import Ably from 'ably';
import type { RealtimeTokenIssuer } from '../application/ports';

/**
 * Issues Ably TokenRequests (signed locally with the server-only API key, no network
 * round trip). Clients exchange them with Ably for a short-lived token; the API key
 * itself never leaves the server.
 */
export class AblyTokenIssuer implements RealtimeTokenIssuer {
  private readonly rest: Ably.Rest;
  constructor(apiKey: string) {
    this.rest = new Ably.Rest({ key: apiKey, queryTime: false });
  }
  issue(clientId: string, capability: Record<string, string[]>, ttlMs: number) {
    return this.rest.auth.createTokenRequest({
      clientId,
      capability: JSON.stringify(capability),
      ttl: ttlMs,
    });
  }
}
