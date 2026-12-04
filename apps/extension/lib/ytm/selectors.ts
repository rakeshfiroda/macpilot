import type { Sel } from './dom';

/**
 * YouTube Music page structure, isolated and versioned. When YouTube Music changes its page,
 * only this file should need an update; `diagnose()` in the adapter reports what is missing.
 * A chain (array) is searched hop by hop, so it also works across shadow roots.
 */
export const SELECTORS_VERSION = '2026.12.2';

const BAR = 'ytmusic-player-bar';

export const S = {
  playerBar: BAR,
  title: [BAR, '.title'],
  byline: [BAR, '.byline'],
  artwork: [BAR, '.thumbnail img, img.image'],
  playPause: [BAR, '#play-pause-button'],
  next: [BAR, '.next-button'],
  previous: [BAR, '.previous-button'],
  repeat: [BAR, '.repeat'],
  video: 'video',
  searchInput: ['ytmusic-search-box', 'input'],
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
} as const satisfies Record<string, Sel>;

/** Selectors that must exist on a working YouTube Music page. */
export const REQUIRED: Array<keyof typeof S> = [
  'playerBar',
  'playPause',
  'next',
  'previous',
  'searchInput',
];
