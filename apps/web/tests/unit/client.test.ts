import { describe, expect, it, vi } from 'vitest';
import {
  generateControllerKeyPair,
  importPublicKey,
  verifySignature,
  type SignedCommand,
} from '@macpilot/protocol';
import { Coalescer } from '../../app/utils/coalescer';
import { DeviceSession, type SessionSnapshot } from '../../app/utils/deviceSession';
import type { ConnectionStatus, RealtimeTransport } from '../../app/utils/transport';

// Test double for the realtime transport (tests only; never shipped).
class FakeTransport implements RealtimeTransport {
  conn = new Set<(s: ConnectionStatus) => void>();
  state = new Set<(m: unknown) => void>();
  results = new Set<(m: unknown) => void>();
  presence = new Set<(o: boolean) => void>();
  published: SignedCommand[] = [];
  failPublish = false;
  connect() {}
  close() {}
  onConnection(cb: any) {
    this.conn.add(cb);
    return () => this.conn.delete(cb);
  }
  onState(_d: string, cb: any) {
    this.state.add(cb);
    return () => this.state.delete(cb);
  }
  onResult(_d: string, cb: any) {
    this.results.add(cb);
    return () => this.results.delete(cb);
  }
  onPresence(_d: string, cb: any) {
    this.presence.add(cb);
    return () => this.presence.delete(cb);
  }
  async publishCommand(_d: string, c: SignedCommand) {
    if (this.failPublish) throw new Error('x');
    this.published.push(c);
  }
  emitConn(s: ConnectionStatus) {
    this.conn.forEach((l) => l(s));
  }
  emitPresence(o: boolean) {
    this.presence.forEach((l) => l(o));
  }
  emitState(m: unknown) {
    this.state.forEach((l) => l(m));
  }
  emitResult(m: unknown) {
    this.results.forEach((l) => l(m));
  }
}

const deviceId = '6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11';
const controllerId = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9';
const keyId = '9e8d7c6b-5a49-4382-a716-05f4e3d2c1b0';

async function setup() {
  const kp = await generateControllerKeyPair();
  const t = new FakeTransport();
  let snap!: SessionSnapshot;
  const s = new DeviceSession(
    t,
    { deviceId, controllerId, keyId, privateKey: kp.privateKey },
    (x) => (snap = x),
  );
  s.start();
  return {
    s,
    t,
    kp,
    get snap() {
      return snap;
    },
  };
}
const envOf = (c: SignedCommand) => JSON.parse(c.envelope);
const result = (commandId: string, status: string, extra: object = {}) => ({
  type: 'command.result',
  commandId,
  deviceId,
  status,
  timestamp: 1,
  ...extra,
});

describe('DeviceSession', () => {
  it('requests a snapshot when connected and applies it', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    await vi.waitFor(() => expect(h.t.published).toHaveLength(1));
    expect(envOf(h.t.published[0]!).type).toBe('state.requestSnapshot');
    h.t.emitState({
      type: 'device.state.snapshot',
      deviceId,
      sessionEpoch: 'e1',
      revision: 3,
      timestamp: 1,
      state: { audio: { output: { volume: 40, muted: false } } },
    });
    expect(h.snap.synced.state.audio?.output?.volume).toBe(40);
  });

  it('signs commands verifiably and reports only what the Mac confirms', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    const c = await h.s.send('audio.output.setVolume', { volume: 55 });
    expect(c.status).toBe('sending');
    const signed = h.t.published.at(-1)!;
    const pub = await importPublicKey(
      Buffer.from(new Uint8Array(await crypto.subtle.exportKey('raw', h.kp.publicKey))).toString(
        'base64url',
      ),
    );
    expect(await verifySignature(signed, pub)).toBe(true);
    expect(envOf(signed)).toMatchObject({
      type: 'audio.output.setVolume',
      payload: { volume: 55 },
      deviceId,
      controllerId,
      keyId,
    });

    h.t.emitResult(result(c.commandId, 'accepted'));
    expect(h.snap.commands[0]!.status).toBe('accepted');
    h.t.emitResult(result(c.commandId, 'succeeded', { stateRevision: 9, result: { volume: 55 } }));
    expect(h.snap.commands[0]).toMatchObject({ status: 'succeeded', stateRevision: 9 });
    expect(h.snap.commands[0]!.rttMs).toBeGreaterThanOrEqual(0);
    // Late duplicates do not change a final status.
    h.t.emitResult(
      result(c.commandId, 'failed', { error: { code: 'X_Y', message: 'late', retryable: false } }),
    );
    expect(h.snap.commands[0]!.status).toBe('succeeded');
  });

  it('request() resolves with the result payload, and with errors without throwing', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    await vi.waitFor(() => expect(h.t.published).toHaveLength(1));
    const p = h.s.request('apps.list', {});
    await vi.waitFor(() => expect(h.t.published).toHaveLength(2));
    const id = envOf(h.t.published[1]!).commandId;
    const apps = [{ bundleId: 'com.apple.Safari', name: 'Safari' }];
    h.t.emitResult(result(id, 'succeeded', { result: { apps } }));
    await expect(p).resolves.toMatchObject({ status: 'succeeded', result: { apps } });
    // The payload is not kept in the snapshot.
    expect(JSON.stringify(h.snap)).not.toContain('com.apple.Safari');

    const q = h.s.request('system.lock', {});
    await vi.waitFor(() => expect(h.t.published).toHaveLength(3));
    const id2 = envOf(h.t.published[2]!).commandId;
    h.t.emitResult(
      result(id2, 'permission_denied', {
        error: { code: 'PERMISSION_REQUIRED', message: 'Allow MacPilot', retryable: false },
      }),
    );
    await expect(q).resolves.toMatchObject({
      status: 'permission_denied',
      error: { code: 'PERMISSION_REQUIRED' },
    });
  });

  it('request() fails a result that does not match its schema', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    await vi.waitFor(() => expect(h.t.published).toHaveLength(1));
    const p = h.s.request('media.search', { query: 'song' });
    await vi.waitFor(() => expect(h.t.published).toHaveLength(2));
    const id = envOf(h.t.published[1]!).commandId;
    const bad = [
      { id: 'x', title: 'T', subtitle: '', artworkUrl: 'javascript:1', durationSeconds: null },
    ];
    h.t.emitResult(result(id, 'succeeded', { result: { results: bad } }));
    await expect(p).resolves.toMatchObject({ status: 'failed', error: { code: 'INVALID_RESULT' } });
  });

  it('request() resolves immediately when the command cannot be sent', async () => {
    const h = await setup();
    await expect(h.s.request('system.sleep', {})).resolves.toMatchObject({
      status: 'send_failed',
      error: { code: 'NOT_CONNECTED' },
    });
  });

  it('does not queue commands while disconnected or when the Mac is offline', async () => {
    const h = await setup();
    expect((await h.s.send('audio.output.mute', {})).error?.code).toBe('NOT_CONNECTED');
    h.t.emitConn('connected');
    h.t.emitPresence(false);
    expect((await h.s.send('audio.output.mute', {})).error?.code).toBe('DEVICE_OFFLINE');
    expect(h.t.published.filter((p) => envOf(p).type === 'audio.output.mute')).toHaveLength(0);
  });

  it('marks unanswered commands as timed out (unknown result)', async () => {
    vi.useFakeTimers();
    try {
      const h = await setup();
      h.t.emitPresence(true);
      h.t.emitConn('connected');
      const c = await h.s.send('audio.output.unmute', {});
      await vi.advanceTimersByTimeAsync(3000 + 4000 + 1);
      expect(h.snap.commands.find((x) => x.commandId === c.commandId)).toMatchObject({
        status: 'timed_out',
        error: { code: 'NO_RESPONSE' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a publish failure instead of pretending to send', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    h.t.failPublish = true;
    expect((await h.s.send('audio.output.mute', {})).status).toBe('send_failed');
  });

  it('ignores invalid or foreign results and asks for a snapshot on a revision gap', async () => {
    const h = await setup();
    h.t.emitPresence(true);
    h.t.emitConn('connected');
    await vi.waitFor(() => expect(h.t.published).toHaveLength(1));
    h.t.emitState({
      type: 'device.state.snapshot',
      deviceId,
      sessionEpoch: 'e1',
      revision: 1,
      timestamp: 1,
      state: {},
    });
    h.t.emitResult({ nonsense: true });
    h.t.emitResult({
      ...result('00000000-0000-4000-8000-000000000000', 'succeeded'),
      deviceId: 'other',
    });
    vi.useFakeTimers({ now: Date.now() + 5000 });
    try {
      h.t.emitState({
        type: 'device.state.patch',
        deviceId,
        sessionEpoch: 'e1',
        revision: 5,
        timestamp: 1,
        changes: { 'audio.output.volume': 1 },
      });
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() =>
      expect(h.t.published.filter((p) => envOf(p).type === 'state.requestSnapshot')).toHaveLength(
        2,
      ),
    );
  });
});

describe('Coalescer (slider)', () => {
  it('sends at most once per interval, then the latest value, and commits the final value', () => {
    let t = 0;
    const sent: number[] = [];
    const timers: Array<{ at: number; fn: () => void }> = [];
    const c = new Coalescer<number>(
      (v) => sent.push(v),
      150,
      () => t,
      (fn, ms) => (timers.push({ at: t + ms, fn }), timers.length as any),
      () => timers.splice(0),
    );
    c.update(10); // immediate
    t = 20;
    c.update(11);
    t = 50;
    c.update(12);
    t = 100;
    c.update(13);
    expect(sent).toEqual([10]);
    t = 150;
    timers.shift()!.fn(); // scheduled flush sends the latest only
    expect(sent).toEqual([10, 13]);
    t = 160;
    c.update(14);
    t = 170;
    c.commit(15); // release: final value immediately
    expect(sent).toEqual([10, 13, 15]);
    c.commit(15); // unchanged final value is not re-sent
    expect(sent).toEqual([10, 13, 15]);
  });
});
