import type { DeviceState } from '@macpilot/protocol';

/** Now-playing report, as published in device state `media.session`. */
export type MediaSession = NonNullable<NonNullable<DeviceState['media']>['session']>;

export interface SearchItem {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string | null;
  durationSeconds: number | null;
  /** Present only when the phone asked for kinds (newer phones). */
  kind?: ResultKind;
}

export type ResultKind = 'song' | 'video' | 'album' | 'artist' | 'playlist';
export type SearchKind = 'all' | 'songs' | 'albums' | 'artists' | 'playlists';
/** Album, artist and playlist ids (browse, channel and list ids). */
export const COLLECTION_ID = /^[A-Za-z0-9_-]{2,64}$/;

/** Error with a code the phone can show (UPPER_SNAKE). */
export class OpError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Content script <-> background messages (inside the extension only). */
export type TabMessage =
  | { type: 'mp:op'; op: string; params: Record<string, unknown> }
  | { type: 'mp:report' }
  | { type: 'mp:diagnose' };

export type TabReply =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; error: { code: string; message: string } };

export type BackgroundMessage = { type: 'mp:state'; session: MediaSession } | { type: 'mp:status' };

export const TRACK_ID = /^[A-Za-z0-9_-]{6,64}$/;
export const YTM_ORIGIN = 'https://music.youtube.com';
