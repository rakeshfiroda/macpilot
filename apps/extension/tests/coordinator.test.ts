import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Coordinator, type Deps, type NativePort } from '../lib/coordinator';
import { listTabs, runTabOp, type TabsApi } from '../lib/tabs';
import type { MediaSession, TabMessage, TabReply } from '../lib/types';

class FakePort implements NativePort {
  sent: Array<Record<string, unknown>> = [];
  private msg: (m: unknown) => void = () => {};
  private disc: (e: string | null) => void = () => {};
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>);
  }
  disconnect() {}
  onMessage(cb: (m: unknown) => void) {
    this.msg = cb;
  }
  onDisconnect(cb: (e: string | null) => void) {
    this.disc = cb;
  }
  emit(m: unknown) {
    this.msg(m);
  }
  drop(e: string | null) {
    this.disc(e);
  }
  of(kind: string) {
    return this.sent.filter((m) => m.kind === kind);
  }
}

function tab(id: number, url: string, extra: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id,
    windowId: 1,
    url,
    title: `Tab ${id}`,
    active: false,
    audible: false,
    incognito: false,
    ...extra,
  } as chrome.tabs.Tab;
}

function fakeTabs(tabs: chrome.tabs.Tab[]): TabsApi & { removed: number[]; created: string[] } {
  const api = {
    removed: [] as number[],
    created: [] as string[],
    query: async (q: chrome.tabs.QueryInfo) =>
      tabs.filter((t) => !q.url || t.url!.startsWith(String(q.url).replace('*', ''))),
    get: async (id: number) => {
      const t = tabs.find((x) => x.id === id);
      if (!t) throw new Error('No tab');
      return t;
    },
    create: async (p: chrome.tabs.CreateProperties) => {
      api.created.push(p.url!);
      return tab(99, p.url!);
    },
    update: async (id: number) => tabs.find((t) => t.id === id),
    reload: async () => {},
    remove: async (ids: number[]) => {
      api.removed.push(...ids);
    },
    focusWindow: async () => {},
  };
  return api;
}

const ready = (title: string, playing: boolean): MediaSession => ({
  status: 'ready',
  provider: 'youtube_music',
  tabId: null,
  title,
  playing,
});

let port: FakePort;
let timers: Array<() => void>;
let sendToTab: ReturnType<typeof vi.fn<(id: number, m: TabMessage) => Promise<TabReply>>>;
let clock: number;
let tabsApi: ReturnType<typeof fakeTabs>;
let c: Coordinator;

function flush() {
  const t = timers;
  timers = [];
  t.forEach((f) => f());
}

beforeEach(() => {
  port = new FakePort();
  timers = [];
  clock = 1000;
  sendToTab = vi.fn(async () => ({ ok: true, result: { accepted: true } }) as TabReply);
  tabsApi = fakeTabs([
    tab(5, 'https://music.youtube.com/watch?v=x'),
    tab(6, 'https://example.com/a'),
  ]);
  const deps: Deps = {
    connectNative: () => port,
    tabs: tabsApi,
    sendToTab,
    inject: async () => {},
    version: '0.3.0',
    now: () => clock,
    setTimeout: (fn) => {
      timers.push(fn);
      return fn;
    },
    clearTimeout: (h) => {
      timers = timers.filter((f) => f !== h);
    },
  };
  c = new Coordinator(deps);
  c.connect();
  port.emit({ v: 1, kind: 'host', agentConnected: true });
});

async function request(op: string, params: Record<string, unknown> = {}, id = 'r1') {
  port.emit({ v: 1, kind: 'request', id, op, params });
  await vi.waitFor(() => expect(port.of('response').find((m) => m.id === id)).toBeDefined());
  return port.of('response').find((m) => m.id === id)!;
}

describe('native link', () => {
  it('says hello and publishes the no-player state', () => {
    expect(port.sent[0]).toEqual({
      v: 1,
      kind: 'hello',
      extensionVersion: '0.3.0',
      adapters: ['youtube_music'],
    });
    expect(port.of('state').at(-1)).toMatchObject({ session: { status: 'no_player' } });
    expect(c.status()).toMatchObject({
      native: 'connected',
      agentConnected: true,
      lastError: null,
    });
  });

  it('reconnects with backoff after the helper exits', () => {
    port.drop('Specified native messaging host not found.');
    expect(c.status()).toMatchObject({
      native: 'disconnected',
      lastError: 'Specified native messaging host not found.',
    });
    const next = new FakePort();
    port = next;
    flush();
    expect(next.of('hello')).toHaveLength(1);
  });

  it('rejects unknown ops and ignores malformed ids', async () => {
    const r = await request('system.shutdown');
    expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    port.emit({ v: 1, kind: 'request', id: 'bad id!', op: 'media.play', params: {} });
    expect(port.of('response')).toHaveLength(1);
  });
});

describe('media routing', () => {
  it('publishes the selected session with its tab id, once per change', () => {
    c.onTabState(5, ready('Song', false));
    flush();
    c.onTabState(5, ready('Song', false));
    flush();
    const states = port.of('state').filter((m) => (m.session as MediaSession).status === 'ready');
    expect(states).toHaveLength(1);
    expect(states[0]!.session).toMatchObject({ tabId: 5, title: 'Song' });
  });

  it('publishes the first change at once and coalesces a burst', () => {
    clock += 1000;
    c.onTabState(5, ready('Song', false));
    const ready1 = () =>
      port.of('state').filter((m) => (m.session as MediaSession).status === 'ready');
    expect(ready1()).toHaveLength(1); // no timer needed
    c.onTabState(5, ready('Song', true));
    c.onTabState(5, ready('Song 2', true));
    expect(ready1()).toHaveLength(1);
    clock += 100;
    flush();
    expect(ready1()).toHaveLength(2);
    expect(ready1()[1]!.session).toMatchObject({ title: 'Song 2', playing: true });
  });

  it('prefers the playing tab, then the most recent', () => {
    c.onTabState(5, ready('A', true));
    clock += 10;
    c.onTabState(7, ready('B', false));
    expect(c.selectedTab()).toBe(5);
    c.onTabState(5, ready('A', false));
    clock += 10;
    c.onTabState(7, ready('B', false));
    expect(c.selectedTab()).toBe(7);
    c.onTabGone(7);
    expect(c.selectedTab()).toBe(5);
  });

  it('sends media ops to the selected tab and passes its errors through', async () => {
    c.onTabState(5, ready('A', true));
    expect(await request('media.next')).toMatchObject({ ok: true, result: { accepted: true } });
    expect(sendToTab).toHaveBeenCalledWith(5, { type: 'mp:op', op: 'media.next', params: {} });
    sendToTab.mockResolvedValueOnce({
      ok: false,
      error: { code: 'AUTOPLAY_BLOCKED', message: 'blocked' },
    });
    expect(await request('media.play', {}, 'r2')).toMatchObject({
      ok: false,
      error: { code: 'AUTOPLAY_BLOCKED' },
    });
  });

  it('needs a player for media ops', async () => {
    expect(await request('media.play')).toMatchObject({ ok: false, error: { code: 'NO_PLAYER' } });
  });

  it('opens YouTube Music, reusing an open tab', async () => {
    expect(await request('media.openPlayer')).toMatchObject({ ok: true });
    expect(tabsApi.created).toEqual([]);
  });
});

describe('tabs', () => {
  const api = fakeTabs([
    tab(1, 'https://music.youtube.com/', { audible: true, active: true }),
    tab(2, 'https://news.example.org/x?secret=1', { title: 'x'.repeat(200) }),
    tab(3, 'chrome://settings'),
    tab(4, 'https://private.example', { incognito: true }),
  ]);

  it('lists non-incognito tabs with host only and short titles', async () => {
    const { tabs } = await listTabs(api);
    expect(tabs.map((t) => t.tabId)).toEqual([1, 2, 3]);
    expect(tabs[0]).toEqual({
      tabId: 1,
      windowId: 1,
      title: 'Tab 1',
      host: 'music.youtube.com',
      active: true,
      audible: true,
      media: true,
    });
    expect(tabs[1]!.host).toBe('news.example.org');
    expect(Array.from(tabs[1]!.title)).toHaveLength(120);
    expect(tabs[2]!.host).toBe('');
  });

  it('opens only http(s) links', async () => {
    await expect(
      runTabOp(api, 'browser.openTab', { url: 'javascript:alert(1)' }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(
      runTabOp(api, 'browser.openTab', { url: 'file:///etc/passwd' }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(
      runTabOp(api, 'browser.openTab', { url: 'https://example.com/' }),
    ).resolves.toEqual({ tabId: 99 });
  });

  it('closes only existing, non-incognito tabs', async () => {
    await expect(runTabOp(api, 'browser.closeTabs', { tabIds: [2, 4, 50] })).resolves.toEqual({
      closed: 1,
    });
    expect(api.removed).toEqual([2]);
    await expect(runTabOp(api, 'browser.activateTab', { tabId: 4 })).rejects.toMatchObject({
      code: 'TAB_NOT_FOUND',
    });
  });
});
