import {
  createClient,
  FetchRequest,
  RealtimePresence,
  WebSocketTransport,
  type PubSubClient,
} from '@ably/pubsub-device/modular';
import type { RealtimeChannel, TokenRequest } from '@ably/pubsub-device';
import { channels, type SignedCommand } from '@macpilot/protocol';
import type { ConnectionStatus, RealtimeTransport } from './transport';

/**
 * Ably implementation using the modular build (WebSocket + presence only) to keep the
 * bundle small. Authentication is token-only: `getTokenRequest` calls our server, which
 * returns a short-lived, channel-scoped TokenRequest. No Ably key is ever in the client.
 */
export class AblyTransport implements RealtimeTransport {
  private client: PubSubClient | null = null;
  private connectionListeners = new Set<(s: ConnectionStatus, reason?: string) => void>();

  constructor(private readonly getTokenRequest: () => Promise<TokenRequest>) {}

  private ensure(): PubSubClient {
    if (this.client) return this.client;
    this.client = createClient({
      plugins: { WebSocketTransport, FetchRequest, RealtimePresence },
      autoConnect: false,
      authCallback: (_params, cb) => {
        this.getTokenRequest().then(
          (tr) => cb(null, tr),
          (err: Error) => cb(err.message, null),
        );
      },
      // Do not echo our own publishes back to us.
      echoMessages: false,
    });
    this.client.connection.on((change) => {
      const map: Record<string, ConnectionStatus> = {
        initialized: 'connecting',
        connecting: 'connecting',
        connected: 'connected',
        disconnected: 'reconnecting',
        suspended: 'offline',
        closing: 'offline',
        closed: 'offline',
        failed: 'failed',
      };
      const s = map[change.current] ?? 'offline';
      this.connectionListeners.forEach((l) => l(s, change.reason?.message));
    });
    return this.client;
  }

  private channel(name: string): RealtimeChannel {
    return this.ensure().channels.get(name);
  }

  connect() {
    this.ensure().connect();
  }

  close() {
    this.client?.close();
    this.client = null;
    this.connectionListeners.clear();
  }

  onConnection(cb: (s: ConnectionStatus, reason?: string) => void) {
    this.connectionListeners.add(cb);
    return () => this.connectionListeners.delete(cb);
  }

  private onMessages(name: string, cb: (data: unknown) => void) {
    const ch = this.channel(name);
    const listener = (m: { data?: unknown }) => cb(m.data);
    void ch.subscribe(listener);
    return () => ch.unsubscribe(listener);
  }

  onState(deviceId: string, cb: (msg: unknown) => void) {
    return this.onMessages(channels.state(deviceId), cb);
  }

  onResult(deviceId: string, cb: (msg: unknown) => void) {
    return this.onMessages(channels.results(deviceId), cb);
  }

  onPresence(deviceId: string, cb: (online: boolean) => void) {
    const ch = this.channel(channels.presence(deviceId));
    const clientId = `device:${deviceId}`;
    const refresh = async () => {
      try {
        const members = await ch.presence.get();
        cb(members.some((m) => m.clientId === clientId));
      } catch {
        /* reported through connection state */
      }
    };
    void ch.presence.subscribe(refresh);
    void refresh();
    return () => ch.presence.unsubscribe(refresh);
  }

  async publishCommand(deviceId: string, cmd: SignedCommand) {
    await this.channel(channels.commands(deviceId)).publish('command', cmd);
  }
}
