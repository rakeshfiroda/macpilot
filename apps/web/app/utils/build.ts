/** This app build's identity (set at build time in nuxt.config.ts). */
declare const __MP_BUILD__: { sha: string; time: string };

export interface BuildInfo {
  sha: string;
  time: string;
}

export const CURRENT_BUILD: BuildInfo = __MP_BUILD__;

/** "6 Dec, 18:43" in the phone's time zone; the year only when it isn't this year. */
export function buildDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === now.getFullYear();
  const date = d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${date}, ${time}`;
}

/** True when the server reports a different build than the one running. */
export function isNewer(latest: BuildInfo | null, current: BuildInfo = CURRENT_BUILD): boolean {
  if (!latest) return false;
  return latest.sha !== current.sha || latest.time !== current.time;
}
