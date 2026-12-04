import { OpError } from './types';

/** Chrome tab management for the phone. Incognito tabs are never listed or touched. */
export interface TabsApi {
  query(q: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]>;
  get(id: number): Promise<chrome.tabs.Tab>;
  create(p: chrome.tabs.CreateProperties): Promise<chrome.tabs.Tab>;
  update(id: number, p: chrome.tabs.UpdateProperties): Promise<chrome.tabs.Tab | undefined>;
  reload(id: number): Promise<void>;
  remove(ids: number[]): Promise<void>;
  focusWindow(id: number): Promise<void>;
}

export function chromeTabs(): TabsApi {
  return {
    query: (q) => chrome.tabs.query(q),
    get: (id) => chrome.tabs.get(id),
    create: (p) => chrome.tabs.create(p),
    update: (id, p) => chrome.tabs.update(id, p),
    reload: (id) => chrome.tabs.reload(id),
    remove: (ids) => chrome.tabs.remove(ids),
    focusWindow: async (id) => {
      await chrome.windows.update(id, { focused: true });
    },
  };
}

export const MAX_TABS = 100;
const TITLE_MAX = 120;

export function hostOf(url: string | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.slice(0, 255) : '';
  } catch {
    return '';
  }
}

function clipTitle(t: string | undefined): string {
  const cps = Array.from((t ?? '').replace(/\s+/g, ' ').trim());
  return cps.length > TITLE_MAX ? cps.slice(0, TITLE_MAX - 1).join('') + '…' : cps.join('');
}

export const isMediaHost = (host: string) => host === 'music.youtube.com';

export async function listTabs(api: TabsApi) {
  const tabs = (await api.query({})).filter((t) => !t.incognito && t.id != null && t.id >= 0);
  return {
    tabs: tabs.slice(0, MAX_TABS).map((t) => {
      const host = hostOf(t.url);
      return {
        tabId: t.id!,
        windowId: Math.max(0, t.windowId),
        title: clipTitle(t.title) || host,
        host,
        active: !!t.active,
        audible: !!t.audible,
        media: isMediaHost(host),
      };
    }),
  };
}

function tabId(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 2_147_483_647) {
    throw new OpError('INVALID_PARAMS', 'Invalid tab.');
  }
  return v;
}

async function ownTab(api: TabsApi, id: number): Promise<chrome.tabs.Tab> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await api.get(id);
  } catch {
    throw new OpError('TAB_NOT_FOUND', 'That tab is closed.');
  }
  if (tab.incognito) throw new OpError('TAB_NOT_FOUND', 'That tab is closed.');
  return tab;
}

export function checkUrl(v: unknown): string {
  if (typeof v !== 'string' || v.length < 8 || v.length > 2048 || !/^https?:\/\/\S+$/.test(v)) {
    throw new OpError('INVALID_PARAMS', 'Only http and https links can be opened.');
  }
  const u = new URL(v);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new OpError('INVALID_PARAMS', 'Only http and https links can be opened.');
  }
  return u.href;
}

export async function runTabOp(api: TabsApi, op: string, params: Record<string, unknown>) {
  switch (op) {
    case 'browser.listTabs':
      return listTabs(api);
    case 'browser.openTab': {
      const tab = await api.create({ url: checkUrl(params.url), active: true });
      if (tab.windowId != null) await api.focusWindow(tab.windowId).catch(() => {});
      return { tabId: tab.id ?? 0 };
    }
    case 'browser.activateTab': {
      const tab = await ownTab(api, tabId(params.tabId));
      await api.update(tab.id!, { active: true });
      await api.focusWindow(tab.windowId).catch(() => {});
      return { accepted: true };
    }
    case 'browser.reloadTab': {
      const tab = await ownTab(api, tabId(params.tabId));
      await api.reload(tab.id!);
      return { accepted: true };
    }
    case 'browser.closeTabs': {
      const ids = params.tabIds;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50)
        throw new OpError('INVALID_PARAMS', 'Invalid tabs.');
      const unique = [...new Set(ids.map(tabId))];
      const closable: number[] = [];
      for (const id of unique) {
        try {
          closable.push((await ownTab(api, id)).id!);
        } catch {
          // already closed or incognito: skip
        }
      }
      if (closable.length) await api.remove(closable);
      return { closed: closable.length };
    }
    default:
      throw new OpError('UNSUPPORTED', 'Unknown browser action.');
  }
}
