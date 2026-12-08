import { runTabOp, type TabsApi } from './tabs';
import { OpError, type MediaSession, type TabMessage, type TabReply, YTM_ORIGIN } from './types';

/**
 * Background coordinator: one native messaging port to the MacPilot host, the YouTube Music
 * tabs' reported sessions, and request routing. Chrome APIs come in through `Deps` so the
 * logic runs under test with fakes.
 */
export interface NativePort {
  postMessage(msg: unknown): void;
  disconnect(): void;
  onMessage(cb: (msg: unknown) => void): void;
  onDisconnect(cb: (error: string | null) => void): void;
}

export interface Deps {
  connectNative(): NativePort;
  tabs: TabsApi;
  sendToTab(tabId: number, msg: TabMessage): Promise<TabReply>;
  /** Inject the YouTube Music content script into a tab that was open before install. */
  inject(tabId: number): Promise<void>;
  version: string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type NativeState = 'connecting' | 'connected' | 'disconnected';

export interface Status {
  native: NativeState;
  agentConnected: boolean;
  lastError: string | null;
  session: MediaSession;
  tabs: number;
}

const OPS = new Set([
  'browser.activateTab',
  'browser.closeTabs',
  'browser.listTabs',
  'browser.openTab',
  'browser.reloadTab',
  'media.getQueue',
  'media.next',
  'media.openPlayer',
  'media.pause',
  'media.play',
  'media.playCollection',
  'media.playTrack',
  'media.previous',
  'media.queueAdd',
  'media.search',
  'media.seek',
  'media.setRepeat',
  'media.setShuffle',
  'media.setVolume',
  'media.toggle',
]);
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
const BACKOFF_MS = [1000, 2000, 5000, 10_000, 30_000];

const NO_PLAYER: MediaSession = {
  status: 'no_player',
  provider: null,
  tabId: null,
  message: 'Open YouTube Music in Chrome on this Mac.',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function errorReply(id: string, e: unknown) {
  const code = e instanceof OpError && ERROR_CODE.test(e.code) ? e.code : 'EXTENSION_ERROR';
  const message =
    e instanceof OpError ? e.message : 'The MacPilot extension hit an unexpected error.';
  return { v: 1, kind: 'response', id, ok: false, error: { code, message: message.slice(0, 300) } };
}

export class Coordinator {
  private port: NativePort | null = null;
  private native: NativeState = 'disconnected';
  private agentConnected = false;
  private lastError: string | null = null;
  private attempt = 0;
  private retry: unknown = null;
  private publishTimer: unknown = null;
  private lastPublishAt = -Infinity;
  private lastPublished = '';
  private readonly sessions = new Map<number, { session: MediaSession; at: number }>();

  constructor(private readonly deps: Deps) {}

  // ---------- native link ----------

  connect(): void {
    if (this.port) return;
    this.deps.clearTimeout(this.retry);
    this.retry = null;
    this.native = 'connecting';
    let port: NativePort;
    try {
      port = this.deps.connectNative();
    } catch (e) {
      this.onDisconnected(e instanceof Error ? e.message : 'Could not start the MacPilot helper.');
      return;
    }
    this.port = port;
    port.onMessage((msg) => this.onNativeMessage(msg));
    port.onDisconnect((err) => {
      if (this.port === port) this.onDisconnected(err);
    });
    port.postMessage({
      v: 1,
      kind: 'hello',
      extensionVersion: this.deps.version,
      adapters: ['youtube_music'],
    });
    this.lastPublished = '';
    this.publishNow();
  }

  private onDisconnected(error: string | null) {
    this.port = null;
    this.native = 'disconnected';
    this.agentConnected = false;
    this.lastError = error ?? 'The MacPilot helper stopped.';
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!;
    this.attempt++;
    this.retry = this.deps.setTimeout(() => this.connect(), delay);
  }

  private onNativeMessage(msg: unknown) {
    if (!isRecord(msg) || msg.v !== 1) return;
    if (msg.kind === 'host') {
      this.native = 'connected';
      this.attempt = 0;
      this.agentConnected = msg.agentConnected === true;
      this.lastError = this.agentConnected ? null : 'The MacPilot app is not running.';
      if (this.agentConnected) {
        this.lastPublished = '';
        this.publishNow();
      }
      return;
    }
    if (msg.kind === 'request') {
      const id = msg.id;
      if (typeof id !== 'string' || !REQUEST_ID.test(id)) return;
      const op = msg.op;
      const params = msg.params;
      if (typeof op !== 'string' || !OPS.has(op) || !isRecord(params)) {
        this.reply(
          errorReply(id, new OpError('INVALID_REQUEST', 'The request was not understood.')),
        );
        return;
      }
      this.handle(op, params).then(
        (result) => this.reply({ v: 1, kind: 'response', id, ok: true, result }),
        (e: unknown) => this.reply(errorReply(id, e)),
      );
    }
  }

  private reply(msg: unknown) {
    try {
      this.port?.postMessage(msg);
    } catch {
      // port closed while the operation ran; the agent times the request out
    }
  }

  // ---------- media sessions ----------

  onTabState(tabId: number, session: MediaSession) {
    this.sessions.set(tabId, { session: { ...session, tabId }, at: this.deps.now() });
    this.schedulePublish();
  }

  onTabGone(tabId: number) {
    if (this.sessions.delete(tabId)) this.schedulePublish();
  }

  /** The tab that is playing; otherwise the one that reported most recently. */
  selectedTab(): number | null {
    let best: { id: number; playing: boolean; at: number } | null = null;
    for (const [id, { session, at }] of this.sessions) {
      const playing = session.playing === true;
      if (!best || (playing && !best.playing) || (playing === best.playing && at > best.at)) {
        best = { id, playing, at };
      }
    }
    return best?.id ?? null;
  }

  session(): MediaSession {
    const id = this.selectedTab();
    return id == null ? NO_PLAYER : this.sessions.get(id)!.session;
  }

  /** Publishes at once when idle; bursts are coalesced to one publish per 100 ms. */
  private schedulePublish() {
    if (this.publishTimer) return;
    const wait = this.lastPublishAt + 100 - this.deps.now();
    if (wait <= 0) {
      this.lastPublishAt = this.deps.now();
      this.publishNow();
      return;
    }
    this.publishTimer = this.deps.setTimeout(() => {
      this.publishTimer = null;
      this.lastPublishAt = this.deps.now();
      this.publishNow();
    }, wait);
  }

  private publishNow() {
    const session = this.session();
    const key = JSON.stringify(session);
    if (key === this.lastPublished || !this.port) return;
    this.lastPublished = key;
    this.reply({ v: 1, kind: 'state', session });
  }

  // ---------- requests ----------

  async handle(op: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (op.startsWith('browser.')) return runTabOp(this.deps.tabs, op, params);
    if (op === 'media.openPlayer') return this.openPlayer();
    const tabId = this.selectedTab();
    if (tabId == null)
      throw new OpError('NO_PLAYER', 'Open YouTube Music in Chrome on this Mac first.');
    const reply = await this.toTab(tabId, { type: 'mp:op', op, params });
    if (!reply.ok) throw new OpError(reply.error.code, reply.error.message);
    return reply.result;
  }

  private async toTab(tabId: number, msg: TabMessage): Promise<TabReply> {
    try {
      return await this.deps.sendToTab(tabId, msg);
    } catch {
      // The content script may be missing (tab opened before install) or reloading.
      try {
        await this.deps.inject(tabId);
        return await this.deps.sendToTab(tabId, msg);
      } catch {
        this.onTabGone(tabId);
        throw new OpError(
          'PLAYER_UNREACHABLE',
          'The YouTube Music tab did not respond. Reload it on the Mac.',
        );
      }
    }
  }

  private async openPlayer() {
    const tabs = (await this.deps.tabs.query({ url: `${YTM_ORIGIN}/*` })).filter(
      (t) => !t.incognito && t.id != null,
    );
    const preferred = this.selectedTab();
    const tab = tabs.find((t) => t.id === preferred) ?? tabs[0];
    if (tab) {
      await this.deps.tabs.update(tab.id!, { active: true });
      await this.deps.tabs.focusWindow(tab.windowId).catch(() => {});
    } else {
      const created = await this.deps.tabs.create({ url: `${YTM_ORIGIN}/`, active: true });
      if (created.windowId != null)
        await this.deps.tabs.focusWindow(created.windowId).catch(() => {});
    }
    return { accepted: true };
  }

  /** Ask every open YouTube Music tab to report again (after the worker restarts). */
  async rediscover() {
    const tabs = await this.deps.tabs.query({ url: `${YTM_ORIGIN}/*` });
    await Promise.all(
      tabs
        .filter((t) => !t.incognito && t.id != null)
        .map((t) => this.toTab(t.id!, { type: 'mp:report' }).catch(() => undefined)),
    );
  }

  status(): Status {
    return {
      native: this.native,
      agentConnected: this.agentConnected,
      lastError: this.lastError,
      session: this.session(),
      tabs: this.sessions.size,
    };
  }
}
