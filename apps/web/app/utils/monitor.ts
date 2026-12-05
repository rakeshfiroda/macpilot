import type { DeviceState } from '@macpilot/protocol';

export type Battery = NonNullable<NonNullable<DeviceState['power']>['battery']>;

export function formatBytes(n?: number | null): string {
  if (n == null) return '–';
  const gb = n / 1024 ** 3;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}

export function formatUptime(s?: number | null): string {
  if (s == null) return '–';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const min = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${min} min` : `${min} min`;
}

export const THERMAL_TEXT: Record<string, string> = {
  nominal: 'Normal',
  fair: 'Warm',
  serious: 'Hot',
  critical: 'Critical',
};

function duration(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/**
 * The battery's time line, only from the Mac's own estimate. Null when the Mac gives none
 * (it often does not right after plugging in); we never guess one.
 */
export function batteryTimeText(b: Battery | null | undefined): string | null {
  if (!b) return null;
  if (b.charging && b.percent === 100) return 'Fully charged';
  const min = b.minutesRemaining;
  if (min == null || min < 0) return b.charging ? 'Charging' : b.pluggedIn ? 'On power' : null;
  return b.charging ? `Full in about ${duration(min)}` : `About ${duration(min)} left`;
}

/** Average and peak of a series, rounded; null when empty. */
export function seriesStats(values: readonly number[]): { avg: number; peak: number } | null {
  if (!values.length) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return { avg: Math.round(sum / values.length), peak: Math.round(Math.max(...values)) };
}
