import type { SignedCommand } from '@macpilot/protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'failed';

/** Narrow realtime interface; the production implementation is Ably (ablyTransport.ts). */
export interface RealtimeTransport {
  connect(): void;
  close(): void;
  onConnection(cb: (s: ConnectionStatus, reason?: string) => void): () => void;
  onState(deviceId: string, cb: (msg: unknown) => void): () => void;
  onResult(deviceId: string, cb: (msg: unknown) => void): () => void;
  /** Called with whether the device agent is currently present on its channel. */
  onPresence(deviceId: string, cb: (online: boolean) => void): () => void;
  publishCommand(deviceId: string, cmd: SignedCommand): Promise<void>;
}
