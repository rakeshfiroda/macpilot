import type { DeviceState } from '@macpilot/protocol';
import type { FavoriteActionId } from './prefs';

export interface FavoriteActionInfo {
  label: string;
  icon: string;
  /** Capability the Mac reports for it. */
  capability: string;
}

/** One-tap actions the user can pin to the dashboard. Labels may depend on the Mac's state. */
export function favoriteAction(id: FavoriteActionId, state: DeviceState): FavoriteActionInfo {
  const playing = state.media?.session?.playing === true;
  const muted = state.audio?.output?.muted === true;
  const micMuted = state.audio?.input?.muted === true;
  switch (id) {
    case 'lock':
      return { label: 'Lock', icon: 'lock', capability: 'system.lock' };
    case 'displayOff':
      return { label: 'Display Off', icon: 'display-off', capability: 'display.sleep' };
    case 'screenOn':
      return { label: 'Screen On', icon: 'display', capability: 'display.wake' };
    case 'playPause':
      return {
        label: playing ? 'Pause' : 'Play',
        icon: playing ? 'pause-solid' : 'play',
        capability: 'media.control',
      };
    case 'next':
      return { label: 'Next Song', icon: 'next', capability: 'media.control' };
    case 'awake1h':
      return { label: 'Awake 1 h', icon: 'cup', capability: 'system.keepAwake' };
    case 'mute':
      return {
        label: muted ? 'Unmute' : 'Mute',
        icon: muted ? 'speaker' : 'speaker-off',
        capability: 'audio.output.mute',
      };
    case 'micMute':
      return {
        label: micMuted ? 'Unmute Mic' : 'Mute Mic',
        icon: micMuted ? 'mic-off' : 'mic',
        capability: 'audio.input.mute',
      };
    case 'darkMode':
      return {
        label: state.display?.appearance === 'dark' ? 'Light Mode' : 'Dark Mode',
        icon: 'appearance',
        capability: 'display.appearance',
      };
    case 'youtube':
      return { label: 'YouTube Music', icon: 'music', capability: 'media.open' };
  }
}

/** Static names for the picker (no state). */
export const FAVORITE_ACTION_NAMES: Record<FavoriteActionId, string> = {
  lock: 'Lock Screen',
  displayOff: 'Display Off',
  screenOn: 'Screen On',
  playPause: 'Play/Pause music',
  next: 'Next song',
  awake1h: 'Remote Access for 1 hour',
  mute: 'Mute/Unmute',
  micMute: 'Mute/Unmute microphone',
  darkMode: 'Dark/Light Mode',
  youtube: 'Show YouTube Music',
};
