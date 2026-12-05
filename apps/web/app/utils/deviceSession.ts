import {
  COMMAND_CATALOG,
  RESULT_VALIDATORS,
  EMPTY_SYNCED_STATE,
  applyStateMessage,
  buildEnvelope,
  signEnvelope,
  validators,
  type CommandPayloads,
  type CommandResult,
  type CommandType,
  type SyncedState,
} from '@macpilot/protocol';
import type { ConnectionStatus, RealtimeTransport } from './transport';

export type CommandStatus = CommandResult['status'] | 'sending' | 'send_failed';

export interface TrackedCommand {
  commandId: string;
  type: CommandType;
  status: CommandStatus;
  sentAt: number;
  error?: { code: string; message: string };
  stateRevision?: number;
  /** Phone → Mac → phone time, when the Mac answered (not for local failures or timeouts). */
  rttMs?: number;
}

export interface SessionSnapshot {
  connection: ConnectionStatus;
  /** Last reason the realtime connection gave for not being connected, if any. */
  connectionReason?: string;
  deviceOnline: boolean | null; // null = unknown yet
  synced: SyncedState;
  commands: TrackedCommand[];
}

/** Terminal outcome of a command, including the Mac's result payload (kept out of the snapshot). */
export interface CommandOutcome {
  status: CommandStatus;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
  /** The Mac's state revision that includes this command's effect, if it reported one. */
  stateRevision?: number;
  rttMs?: number;
}

export interface SessionIdentity {
  deviceId: string;
  controllerId: string;
  keyId: string;
  privateKey: CryptoKey;
}

const TERMINAL: ReadonlySet<CommandStatus> = new Set([
  'succeeded',
  'failed',
  'rejected',
  'expired',
  'unsupported',
  'permission_denied',
  'cancelled',
  'timed_out',
  'result_unknown',
  'send_failed',
]);
/** Extra allowance on top of each command's own timeout for the network round trip. */
const NETWORK_ALLOWANCE_MS = 4000;
const MAX_TRACKED = 20;

/**
 * Controller-side session with one Mac. Owns no UI; the Pinia store mirrors its
 * snapshot. Truthful status: a command is only "succeeded" when the Mac says so.
 */
export class DeviceSession {
  private snap: SessionSnapshot = {
    connection: 'connecting',
    deviceOnline: null,
    synced: EMPTY_SYNCED_STATE,
    commands: [],
  };
  private readonly unsubs: Array<() => void> = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private snapshotRequested = 0;
  private readonly waiters = new Map<string, Array<(o: CommandOutcome) => void>>();
  private readonly results = new Map<string, Record<string, unknown>>();

  constructor(
    private readonly transport: RealtimeTransport,
    private readonly id: SessionIdentity,
    private readonly onChange: (s: SessionSnapshot) => void,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get snapshot(): SessionSnapshot {
    return this.snap;
  }

  start() {
    const d = this.id.deviceId;
    this.unsubs.push(
      this.transport.onConnection((c, reason) => {
        this.set({
          connection: c,
          connectionReason: c === 'connected' ? undefined : (reason ?? this.snap.connectionReason),
        });
        if (c === 'connected') void this.requestSnapshot();
      }),
      this.transport.onState(d, (m) => this.handleState(m)),
      this.transport.onResult(d, (m) => this.handleResult(m)),
      this.transport.onPresence(d, (online) => {
        const wasOnline = this.snap.deviceOnline;
        this.set({ deviceOnline: online });
        if (online && wasOnline === false) void this.requestSnapshot();
      }),
    );
    this.transport.connect();
  }

  stop() {
    this.unsubs.splice(0).forEach((u) => u());
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.waiters.clear();
    this.results.clear();
    this.transport.close();
  }

  /** Re-sync after the app returns to the foreground. */
  resume() {
    void this.requestSnapshot(true);
  }

  async send<T extends CommandType>(type: T, payload: CommandPayloads[T]): Promise<TrackedCommand> {
    const env = buildEnvelope({
      type,
      payload,
      deviceId: this.id.deviceId,
      controllerId: this.id.controllerId,
      keyId: this.id.keyId,
      now: this.now(),
    });
    const tracked: TrackedCommand = {
      commandId: env.commandId,
      type,
      status: 'sending',
      sentAt: this.now(),
    };
    this.track(tracked);
    if (this.snap.connection !== 'connected') {
      return this.finish(env.commandId, 'send_failed', {
        code: 'NOT_CONNECTED',
        message: 'Not connected. Commands are not queued.',
      });
    }
    if (this.snap.deviceOnline === false) {
      return this.finish(env.commandId, 'send_failed', {
        code: 'DEVICE_OFFLINE',
        message: 'Your Mac is offline. Commands are not queued.',
      });
    }
    try {
      await this.transport.publishCommand(
        this.id.deviceId,
        await signEnvelope(env, this.id.privateKey),
      );
    } catch {
      return this.finish(env.commandId, 'send_failed', {
        code: 'PUBLISH_FAILED',
        message: 'Could not send the command.',
      });
    }
    const timeout = COMMAND_CATALOG[type].timeoutMs + NETWORK_ALLOWANCE_MS;
    this.timers.set(
      env.commandId,
      setTimeout(() => {
        const c = this.find(env.commandId);
        if (c && !TERMINAL.has(c.status))
          this.finish(env.commandId, 'timed_out', {
            code: 'NO_RESPONSE',
            message: 'The Mac did not respond in time. The result is unknown.',
          });
      }, timeout),
    );
    return this.find(env.commandId)!;
  }

  /** Sends a command and resolves with its terminal outcome (never rejects). */
  async request<T extends CommandType>(
    type: T,
    payload: CommandPayloads[T],
  ): Promise<CommandOutcome> {
    const c = await this.send(type, payload);
    if (TERMINAL.has(c.status)) return this.outcome(c);
    return new Promise((resolve) => {
      const list = this.waiters.get(c.commandId) ?? [];
      list.push(resolve);
      this.waiters.set(c.commandId, list);
    });
  }

  private outcome(c: TrackedCommand): CommandOutcome {
    const result = this.results.get(c.commandId);
    this.results.delete(c.commandId);
    return {
      status: c.status,
      result,
      error: c.error,
      stateRevision: c.stateRevision,
      rttMs: c.rttMs,
    };
  }

  private async requestSnapshot(force = false) {
    // At most one snapshot request per 2 s unless forced.
    if (!force && this.now() - this.snapshotRequested < 2000) return;
    this.snapshotRequested = this.now();
    if (this.snap.connection !== 'connected' || this.snap.deviceOnline === false) return;
    await this.send('state.requestSnapshot', {});
  }

  private handleState(msg: unknown) {
    const out = applyStateMessage(this.snap.synced, msg, this.now());
    if (out.kind === 'applied') this.set({ synced: out.next });
    else if (out.kind === 'needsSnapshot') void this.requestSnapshot();
  }

  private handleResult(msg: unknown) {
    if (!validators.validateCommandResult(msg)) return;
    const r = msg as CommandResult;
    if (r.deviceId !== this.id.deviceId) return;
    const c = this.find(r.commandId);
    if (!c || TERMINAL.has(c.status)) return; // unknown or already final: ignore late/duplicate results
    if (r.status === 'accepted') return this.update(r.commandId, { status: 'accepted' });
    if (r.result && this.waiters.has(r.commandId)) {
      // The result is shown in the UI (search results, tab titles): check it against its schema.
      const check = RESULT_VALIDATORS[c.type] as ((v: unknown) => boolean) | undefined;
      if (check && !check(r.result)) {
        return this.finish(r.commandId, 'failed', {
          code: 'INVALID_RESULT',
          message: 'The Mac sent a result this app does not understand. Update MacPilot.',
        });
      }
      this.results.set(r.commandId, r.result);
    }
    this.finish(
      r.commandId,
      r.status,
      r.error ? { code: r.error.code, message: r.error.message } : undefined,
      r.stateRevision,
      Math.max(0, this.now() - c.sentAt),
    );
  }

  private find(id: string) {
    return this.snap.commands.find((c) => c.commandId === id);
  }

  private track(c: TrackedCommand) {
    this.set({ commands: [c, ...this.snap.commands].slice(0, MAX_TRACKED) });
  }

  private update(id: string, patch: Partial<TrackedCommand>) {
    this.set({
      commands: this.snap.commands.map((c) => (c.commandId === id ? { ...c, ...patch } : c)),
    });
  }

  private finish(
    id: string,
    status: CommandStatus,
    error?: TrackedCommand['error'],
    stateRevision?: number,
    rttMs?: number,
  ): TrackedCommand {
    const t = this.timers.get(id);
    if (t) (clearTimeout(t), this.timers.delete(id));
    this.update(id, { status, error, stateRevision, rttMs });
    const done = this.find(id)!;
    const waiting = this.waiters.get(id);
    if (waiting) {
      this.waiters.delete(id);
      const o = this.outcome(done);
      waiting.forEach((w) => w(o));
    }
    return done;
  }

  private set(patch: Partial<SessionSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.onChange(this.snap);
  }
}

export function isTerminal(s: CommandStatus) {
  return TERMINAL.has(s);
}
