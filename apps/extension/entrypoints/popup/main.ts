import type { Status } from '../../lib/coordinator';
import type { TabReply } from '../../lib/types';

const $ = (id: string) => document.getElementById(id)!;

function set(id: string, text: string, ok: boolean | null) {
  const el = $(id);
  el.textContent = text;
  el.className = ok == null ? 'wait' : ok ? 'ok' : 'bad';
}

const PLAYER: Record<string, string> = {
  ready: 'Ready',
  no_player: 'Not open',
  incompatible: 'Page not recognised',
  signed_out: 'Signed out',
};

async function refresh() {
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;
  const s = (await chrome.runtime.sendMessage({ type: 'mp:status' })) as Status | undefined;
  if (!s) return;
  set(
    'native',
    s.native === 'connected'
      ? 'Connected'
      : s.native === 'connecting'
        ? 'Connecting…'
        : 'Not found',
    s.native === 'connecting' ? null : s.native === 'connected',
  );
  set('agent', s.agentConnected ? 'Running' : 'Not running', s.agentConnected);
  set('player', PLAYER[s.session.status] ?? s.session.status, s.session.status === 'ready');
  const hint = $('hint');
  hint.hidden = s.native === 'connected' && s.agentConnected;
  hint.textContent =
    s.native !== 'connected'
      ? 'Open MacPilot on this Mac → Settings → Chrome, and turn on Chrome integration.'
      : 'Open the MacPilot app on this Mac.';
  if (s.session.title) {
    $('now').hidden = false;
    $('title').textContent = `${s.session.playing ? '▶︎' : '❚❚'} ${s.session.title}`;
    $('artist').textContent = s.session.artist ?? '';
  }
  if (s.session.tabId != null) {
    try {
      const r = (await chrome.tabs.sendMessage(s.session.tabId, {
        type: 'mp:diagnose',
      })) as TabReply;
      if (r.ok) $('diag').textContent = JSON.stringify(r.result, null, 2);
    } catch {
      $('diag').textContent = 'The YouTube Music tab did not answer. Reload it.';
    }
  }
}

void refresh();
setInterval(() => void refresh(), 2000);
