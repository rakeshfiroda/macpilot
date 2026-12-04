import { Coordinator, type NativePort } from '../lib/coordinator';
import { chromeTabs } from '../lib/tabs';
import { YTM_ORIGIN, type BackgroundMessage, type TabMessage, type TabReply } from '../lib/types';

const HOST = 'dev.macpilot.browser';
const CONTENT_SCRIPT = 'content-scripts/ytmusic.js';

function connectNative(): NativePort {
  const port = chrome.runtime.connectNative(HOST);
  return {
    postMessage: (m) => port.postMessage(m),
    disconnect: () => port.disconnect(),
    onMessage: (cb) => port.onMessage.addListener(cb),
    onDisconnect: (cb) =>
      port.onDisconnect.addListener(() => cb(chrome.runtime.lastError?.message ?? null)),
  };
}

export default defineBackground(() => {
  const coordinator = new Coordinator({
    connectNative,
    tabs: chromeTabs(),
    sendToTab: (tabId, msg: TabMessage) =>
      chrome.tabs.sendMessage<TabMessage, TabReply>(tabId, msg),
    inject: async (tabId) => {
      await chrome.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT] });
    },
    version: chrome.runtime.getManifest().version,
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });

  // An open native messaging port keeps this worker running while the MacPilot app is up
  // (documented Chrome behaviour, see docs/ADR). The alarm only restarts the link if the
  // worker was stopped anyway, e.g. after Chrome restarts or the helper exits.
  coordinator.connect();
  void coordinator.rediscover();
  chrome.alarms.create('mp-reconnect', { periodInMinutes: 1 });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'mp-reconnect') coordinator.connect();
  });
  chrome.runtime.onStartup.addListener(() => coordinator.connect());

  chrome.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
    if (msg?.type === 'mp:state') {
      const tabId = sender.tab?.id;
      const fromYtm = sender.id === chrome.runtime.id && sender.origin === YTM_ORIGIN;
      if (tabId != null && fromYtm && !sender.tab?.incognito)
        coordinator.onTabState(tabId, msg.session);
      return false;
    }
    if (msg?.type === 'mp:status' && sender.id === chrome.runtime.id && !sender.tab) {
      sendResponse(coordinator.status());
      return false;
    }
    return false;
  });

  chrome.tabs.onRemoved.addListener((tabId) => coordinator.onTabGone(tabId));
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url && !change.url.startsWith(`${YTM_ORIGIN}/`)) coordinator.onTabGone(tabId);
  });
});
