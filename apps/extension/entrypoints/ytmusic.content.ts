import { OpError, type TabMessage, type TabReply } from '../lib/types';
import { browserEnv, diagnose, readSession, runOp, video } from '../lib/ytm/adapter';
import { invalidateShadowCache, resolve, shadowOf } from '../lib/ytm/dom';
import { S } from '../lib/ytm/selectors';

export default defineContentScript({
  matches: ['https://music.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    const env = browserEnv();
    let lastKey = '';
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Changes other than position are reported as they happen; position is reported on
    // play/pause/seek and every 30 s while playing, and the phone interpolates in between.
    const report = (force = false) => {
      const session = readSession(env);
      const { positionSeconds: _p, positionAt: _a, ...rest } = session;
      const key = JSON.stringify(rest);
      if (!force && key === lastKey) return;
      lastKey = key;
      chrome.runtime.sendMessage({ type: 'mp:state', session }).catch(() => {});
    };
    // Report at once, then once more after the page settles (labels and artwork can update a
    // moment after the media event). Unchanged state is never sent twice.
    const soon = (force = false) => {
      report(force);
      clearTimeout(timer);
      timer = setTimeout(() => report(), 150);
    };

    let watched: HTMLVideoElement | null = null;
    const onMedia = () => soon(true);
    const watchVideo = () => {
      const v = video(env);
      if (v === watched) return;
      for (const ev of [
        'play',
        'pause',
        'seeked',
        'durationchange',
        'loadedmetadata',
        'ended',
        'ratechange',
      ]) {
        watched?.removeEventListener(ev, onMedia);
        v?.addEventListener(ev, onMedia);
      }
      watched = v;
    };

    // Watch the player controls, including its shadow roots if YouTube Music uses shadow DOM.
    const observer = new MutationObserver(() => {
      watchVideo();
      soon();
    });
    let observedBar: Element | null = null;
    let observedInfo: Element | null = null;
    const observe = () => {
      const bar = resolve(document, S.controls);
      // The newer layout keeps title and artwork outside the controls, in ytmusic-track-info.
      const info = bar?.localName === 'ytmusic-player-bar' ? null : resolve(document, S.trackInfo);
      if (bar && bar === observedBar && info === observedInfo) return;
      observedBar = bar;
      observedInfo = info;
      observer.disconnect();
      const options: MutationObserverInit = {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['src', 'aria-label', 'title', 'repeat-mode', 'repeat-mode_'],
      };
      for (const el of bar ? [bar, info] : [document.body]) {
        if (!el) continue;
        observer.observe(el, options);
        const own = shadowOf(el);
        if (own) observer.observe(own, options);
      }
    };
    observe();
    watchVideo();
    report(true);

    // Fallback while the tab is visible: re-find the player (it can be re-created) and report
    // if anything changed. report() sends nothing when the session is unchanged.
    setInterval(() => {
      if (document.visibilityState !== 'visible' && observedBar) return;
      if (!observedBar?.isConnected || (observedInfo && !observedInfo.isConnected)) {
        invalidateShadowCache();
        observedBar = null;
      }
      observe();
      watchVideo();
      report();
    }, 1000);

    setInterval(() => {
      if (watched && !watched.paused) report(true);
    }, 30_000);

    chrome.runtime.onMessage.addListener((msg: TabMessage, _sender, sendResponse) => {
      if (msg?.type === 'mp:report') {
        report(true);
        sendResponse({ ok: true, result: {} } satisfies TabReply);
        return false;
      }
      if (msg?.type === 'mp:diagnose') {
        sendResponse({ ok: true, result: diagnose(env) } satisfies TabReply);
        return false;
      }
      if (msg?.type !== 'mp:op') return false;
      runOp(env, msg.op, msg.params ?? {})
        .then((result) => sendResponse({ ok: true, result } satisfies TabReply))
        .catch((e: unknown) => {
          const error =
            e instanceof OpError
              ? { code: e.code, message: e.message.slice(0, 300) }
              : { code: 'ADAPTER_ERROR', message: 'YouTube Music did not respond as expected.' };
          sendResponse({ ok: false, error } satisfies TabReply);
        })
        .finally(() => soon(true));
      return true;
    });
  },
});
