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
]);

export const COMMAND_LABELS: Record<string, string> = {
  'audio.output.setVolume': 'Volume',
  'audio.output.mute': 'Mute',
  'audio.output.unmute': 'Unmute',
  'audio.output.selectDevice': 'Output device',
  'audio.input.setVolume': 'Mic level',
  'audio.input.mute': 'Mute mic',
  'audio.input.unmute': 'Unmute mic',
  'audio.input.selectDevice': 'Microphone',
  'system.sleep': 'Sleep',
  'system.lock': 'Lock screen',
  'system.keepAwake': 'Remote Access Mode',
  'display.sleep': 'Display off',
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
  'media.openPlayer': 'Open YouTube Music',
  'browser.openTab': 'Open link',
  'browser.activateTab': 'Show tab',
  'browser.reloadTab': 'Reload tab',
  'browser.closeTabs': 'Close tabs',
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
