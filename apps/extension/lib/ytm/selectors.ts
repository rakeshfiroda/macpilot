/**
 * YouTube Music page structure, isolated and versioned. When YouTube Music changes its page,
 * only this file should need an update; `diagnose()` in the adapter reports what is missing.
 */
export const SELECTORS_VERSION = '2026.12.1';

export const S = {
  playerBar: 'ytmusic-player-bar',
  title: 'ytmusic-player-bar .title',
  byline: 'ytmusic-player-bar .byline',
  artwork: 'ytmusic-player-bar .thumbnail img, ytmusic-player-bar img.image',
  playPause: 'ytmusic-player-bar #play-pause-button',
  next: 'ytmusic-player-bar .next-button',
  previous: 'ytmusic-player-bar .previous-button',
  repeat: 'ytmusic-player-bar .repeat',
  video: 'video',
  searchInput: 'ytmusic-search-box input',
  searchPage: 'ytmusic-search-page',
  resultRows: 'ytmusic-card-shelf-renderer, ytmusic-responsive-list-item-renderer',
  rowLink: 'a[href*="watch?v="]',
  rowTitle: '.title-column .title, .title',
  rowSecondary: '.secondary-flex-columns, .subtitle',
  rowPlay: 'ytmusic-play-button-renderer',
  queueItems: 'ytmusic-player-queue-item',
  queueTitle: '.song-title',
  queueByline: '.byline',
  queueDuration: '.duration',
  queuePlay: 'ytmusic-play-button-renderer, .song-info',
} as const;

/** Selectors that must exist on a working YouTube Music page. */
export const REQUIRED: Array<keyof typeof S> = [
  'playerBar',
  'playPause',
  'next',
  'previous',
  'searchInput',
];
