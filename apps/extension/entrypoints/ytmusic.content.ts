import { OpError, type TabMessage, type TabReply } from '../lib/types';
import { browserEnv, diagnose, readSession, runOp, video } from '../lib/ytm/adapter';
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
    const soon = (force = false) => {
      clearTimeout(timer);
      timer = setTimeout(() => report(force), 250);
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

    const observer = new MutationObserver(() => {
      watchVideo();
      soon();
    });
    const observe = () => {
      const bar = document.querySelector(S.playerBar);
      observer.disconnect();
      observer.observe(bar ?? document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['src', 'aria-label', 'title', 'repeat-mode', 'repeat-mode_'],
      });
    };
    observe();
    watchVideo();
    report(true);

    // Until the player bar appears, recheck (it decides ready vs incompatible).
    const boot = setInterval(() => {
      if (document.querySelector(S.playerBar)) {
        clearInterval(boot);
        observe();
      }
      watchVideo();
      report();
    }, 1000);
    setTimeout(() => clearInterval(boot), 16_000);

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
