import type { DeviceState } from '@macpilot/protocol';

export interface CachedState {
  savedAt: number;
  state: DeviceState;
}

/**
 * The part of a Mac's state worth showing while it can't be reached: what it is, power, audio,
 * display, what was playing, and its capabilities. App lists, tabs and monitor samples are
 * left out (large, and meaningless once stale). Playback is stored as paused, so a stale screen
 * never looks like music is playing.
 */
export function cacheableState(s: DeviceState): DeviceState {
  const out: DeviceState = {};
  if (s.device) out.device = s.device;
  if (s.connection) out.connection = s.connection;
  if (s.audio) out.audio = s.audio;
  if (s.power) out.power = s.power;
  if (s.display) out.display = s.display;
  if (s.permissions) out.permissions = s.permissions;
  if (s.capabilities) out.capabilities = s.capabilities;
  if (s.browser) out.browser = s.browser;
  const session = s.media?.session;
  if (session) out.media = { session: { ...session, playing: false } };
  return out;
}
