import type { CommandType } from '@macpilot/protocol';
import type { CommandStatus, TrackedCommand } from './deviceSession';

/** One finished command as this phone saw it. Metadata only: never the payload or result. */
export interface HistoryEntry {
  id: string;
  type: CommandType;
  status: CommandStatus;
  at: number;
  error?: { code: string; message: string };
  /** How long the Mac took to answer, as measured on this phone. */
  ms?: number;
}

export const HISTORY_MAX = 100;

/** Background requests the user did not ask for directly; kept out of history. */
export const HISTORY_HIDDEN: ReadonlySet<string> = new Set([
  'state.requestSnapshot',
  'monitor.subscribe',
  'monitor.unsubscribe',
  'apps.icon',
  'apps.list',
  'media.getQueue',
  'media.search',
  'browser.listTabs',
  'system.getInfo',
  'automation.list',
]);

export const COMMAND_LABELS: Record<string, string> = {
  'audio.output.setVolume': 'Volume',
  'audio.output.mute': 'Mute',
  'audio.output.unmute': 'Unmute',
  'audio.output.selectDevice': 'Output device',
  'audio.output.saveVolume': 'Remember volume',
  'audio.output.restoreVolume': 'Restore volume',
  'system.setAppearance': 'Dark / Light Mode',
  'audio.input.setVolume': 'Mic level',
  'audio.input.mute': 'Mute mic',
  'audio.input.unmute': 'Unmute mic',
  'audio.input.selectDevice': 'Microphone',
  'system.sleep': 'Sleep',
  'system.lock': 'Lock screen',
  'system.keepAwake': 'Remote Access Mode',
  'display.sleep': 'Display off',
  'display.wake': 'Screen on',
  'display.adjustBrightness': 'Brightness',
  'apps.launch': 'Open app',
  'apps.activate': 'Switch app',
  'apps.quit': 'Quit app',
  'apps.forceQuit': 'Force quit app',
  'system.getInfo': 'Get info',
  'media.play': 'Play',
  'media.pause': 'Pause',
  'media.toggle': 'Play/Pause',
  'media.next': 'Next song',
  'media.previous': 'Previous song',
  'media.seek': 'Seek',
  'media.setRepeat': 'Repeat',
  'media.setShuffle': 'Shuffle',
  'media.setVolume': 'Player volume',
  'media.search': 'Search music',
  'media.playTrack': 'Play song',
  'media.playCollection': 'Play album, artist or playlist',
  'media.queueAdd': 'Add to Up Next',
  'media.sleepTimer': 'Music sleep timer',
  'media.openPlayer': 'Open YouTube Music',
  'browser.openTab': 'Open link',
  'browser.activateTab': 'Show tab',
  'browser.reloadTab': 'Reload tab',
  'browser.closeTabs': 'Close tabs',
  'automation.saveScene': 'Save scene',
  'automation.deleteScene': 'Delete scene',
  'automation.saveSchedule': 'Save schedule',
  'automation.deleteSchedule': 'Delete schedule',
  'automation.execute': 'Run scene',
  'automation.cancel': 'Stop scene',
  'clipboard.write': 'Send to clipboard',
  'clipboard.read': 'Get clipboard',
  'clipboard.history': 'Clipboard history',
  'system.openURL': 'Open link on Mac',
};

export const STATUS_TEXT: Record<string, string> = {
  sending: 'Sending…',
  accepted: 'Running…',
  succeeded: 'Done',
  failed: 'Failed',
  rejected: 'Rejected by Mac',
  expired: 'Expired',
  unsupported: 'Not supported',
  permission_denied: 'Permission needed',
  cancelled: 'Cancelled',
  timed_out: 'No response',
  result_unknown: 'Result unknown',
  send_failed: 'Not sent',
};

export function commandLabel(type: string): string {
  return COMMAND_LABELS[type] ?? type;
}

const FINISHED: ReadonlySet<CommandStatus> = new Set([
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

/**
 * Adds newly finished, user-visible commands to the log (newest first, bounded). Entries already
 * in the log are left as they are. Returns the same array when nothing changed.
 */
export function mergeHistory(
  log: readonly HistoryEntry[],
  commands: readonly TrackedCommand[],
  max = HISTORY_MAX,
): readonly HistoryEntry[] {
  const known = new Set(log.map((e) => e.id));
  const fresh: HistoryEntry[] = [];
  for (const c of commands) {
    if (known.has(c.commandId) || !FINISHED.has(c.status) || HISTORY_HIDDEN.has(c.type)) continue;
    const e: HistoryEntry = { id: c.commandId, type: c.type, status: c.status, at: c.sentAt };
    if (c.rttMs !== undefined) e.ms = Math.round(c.rttMs);
    if (c.error)
      e.error = { code: c.error.code.slice(0, 64), message: c.error.message.slice(0, 160) };
    fresh.push(e);
  }
  if (!fresh.length) return log;
  return [...fresh, ...log].sort((a, b) => b.at - a.at).slice(0, max);
}

/** Typical (median) response time of the Mac's recent answers, or null with fewer than 3. */
export function typicalLatency(times: readonly number[]): number | null {
  const xs = times.filter((t) => Number.isFinite(t) && t >= 0).slice(0, 10);
  if (xs.length < 3) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** Icon for each user-visible command (MpIcon names). */
export const COMMAND_ICONS: Record<string, string> = {
  'audio.output.setVolume': 'speaker',
  'audio.output.mute': 'speaker-off',
  'audio.output.unmute': 'speaker',
  'audio.output.selectDevice': 'speaker',
  'audio.output.saveVolume': 'speaker-save',
  'audio.output.restoreVolume': 'refresh',
  'system.setAppearance': 'appearance',
  'audio.input.setVolume': 'mic',
  'audio.input.mute': 'mic-off',
  'audio.input.unmute': 'mic',
  'audio.input.selectDevice': 'mic',
  'system.sleep': 'moon',
  'system.lock': 'lock',
  'system.keepAwake': 'cup',
  'display.sleep': 'display-off',
  'display.wake': 'display',
  'display.adjustBrightness': 'sun',
  'apps.launch': 'grid',
  'apps.activate': 'grid',
  'apps.quit': 'x',
  'apps.forceQuit': 'hand',
  'media.play': 'play',
  'media.pause': 'pause-solid',
  'media.toggle': 'play',
  'media.next': 'next',
  'media.previous': 'previous',
  'media.seek': 'music',
  'media.setRepeat': 'repeat',
  'media.setShuffle': 'music',
  'media.setVolume': 'speaker',
  'media.playTrack': 'music',
  'media.playCollection': 'music',
  'media.queueAdd': 'queue-add',
  'media.sleepTimer': 'moon',
  'media.openPlayer': 'music',
  'browser.openTab': 'globe',
  'browser.activateTab': 'globe',
  'browser.reloadTab': 'refresh',
  'browser.closeTabs': 'x',
  'automation.saveScene': 'edit',
  'automation.deleteScene': 'trash',
  'automation.saveSchedule': 'clock',
  'automation.deleteSchedule': 'trash',
  'automation.execute': 'sparkles',
  'automation.cancel': 'stop',
  'clipboard.write': 'clipboard',
  'clipboard.read': 'clipboard',
  'clipboard.history': 'clipboard',
  'system.openURL': 'globe',
};

export function commandIcon(type: string): string {
  return COMMAND_ICONS[type] ?? 'activity';
}

/** Groups entries (newest first) into Today, Yesterday, then dated days, in local time. */
export function groupByDay<T extends { at: number }>(
  entries: readonly T[],
  now: number,
): Array<{ label: string; items: T[] }> {
  const dayStart = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const today = dayStart(now);
  const yesterday = dayStart(today - 1);
  const groups: Array<{ key: number; label: string; items: T[] }> = [];
  for (const e of entries) {
    const k = dayStart(e.at);
    let g = groups.find((x) => x.key === k);
    if (!g) {
      const label =
        k === today
          ? 'Today'
          : k === yesterday
            ? 'Yesterday'
            : new Date(k).toLocaleDateString([], {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              });
      g = { key: k, label, items: [] };
      groups.push(g);
    }
    g.items.push(e);
  }
  return groups.map(({ label, items }) => ({ label, items }));
}

/** Answers slower than twice the typical time are "slow". */
export function isSlow(ms: number, typical: number | null): boolean {
  return typical !== null && ms > typical * 2;
}
