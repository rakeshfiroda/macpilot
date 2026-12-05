import type { DeviceControl } from './useDeviceControl';

/** "Online · 140 ms" style status for a Mac, from what this phone actually knows. */
export function statusLine(c: DeviceControl): {
  text: string;
  tone: 'success' | 'warning' | 'muted';
} {
  const conn = c.connection.value;
  if (conn === 'failed') return { text: 'Cannot connect', tone: 'warning' };
  if (conn !== 'connected')
    return { text: conn === 'offline' ? 'No connection' : 'Connecting…', tone: 'warning' };
  if (c.deviceOnline.value === false) return { text: 'Mac offline', tone: 'muted' };
  if (c.deviceOnline.value === null) return { text: 'Checking Mac…', tone: 'warning' };
  if (c.paused.value) return { text: 'Paused on the Mac', tone: 'warning' };
  const ms = c.latency.value;
  return { text: ms === null ? 'Online' : `Online · ${ms} ms`, tone: 'success' };
}
