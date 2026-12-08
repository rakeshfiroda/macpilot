import type { Pick } from './dom';

/**
 * YouTube Music page structure, isolated and versioned. When YouTube Music changes its page,
 * only this file should need an update; `diagnose()` in the adapter reports what is missing.
 * A chain (array) is searched hop by hop, so it also works across shadow roots; `{ any }` lists
 * alternatives, first match wins.
 *
 * Two player layouts are known: the classic `ytmusic-player-bar`, and the newer
 * `ytmusic-wiz-player-controls` + `ytmusic-track-info` (seen 2026-12-05). The newer controls are
 * found by their accessible labels, so they keep working if class names change.
 */
export const SELECTORS_VERSION = '2026.12.4';

const BAR = 'ytmusic-player-bar';
const WIZ = 'ytmusic-wiz-player-controls';
const INFO = 'ytmusic-track-info';

const labelled = (words: string[], buttonsOnly: boolean) =>
  words
    .flatMap((w) =>
      buttonsOnly
        ? [
            `button[aria-label^="${w}" i]`,
            `[role="button"][aria-label^="${w}" i]`,
            `button[title^="${w}" i]`,
          ]
        : [`[aria-label^="${w}" i]`, `[title^="${w}" i]`],
    )
    .join(', ');

/** Classic bar selector, then a labelled button in the new controls, then any labelled element. */
const control = (classic: string, ...words: string[]): Pick => ({
  any: [
    [BAR, classic],
    [WIZ, labelled(words, true)],
    [WIZ, labelled(words, false)],
  ],
});

export const S = {
  controls: { any: [BAR, WIZ] },
  trackInfo: INFO,
  title: {
    any: [
      [BAR, '.title'],
      [INFO, '.title, [class*="title"]'],
    ],
  },
  byline: {
    any: [
      [BAR, '.byline'],
      [INFO, '.byline, .subtitle, [class*="byline"], [class*="subtitle"]'],
    ],
  },
  artwork: {
    any: [
      [BAR, '.thumbnail img, img.image'],
      [INFO, 'img'],
    ],
  },
  playPause: control('#play-pause-button', 'Play', 'Pause'),
  next: control('.next-button', 'Next'),
  previous: control('.previous-button', 'Previous'),
  repeat: control('.repeat', 'Repeat'),
  shuffle: control('.shuffle', 'Shuffle'),
  video: 'video',
  searchInput: ['ytmusic-search-box', 'input'],
  searchPage: 'ytmusic-search-page',
  resultRows: 'ytmusic-card-shelf-renderer, ytmusic-responsive-list-item-renderer',
  rowLink: 'a[href*="watch?v="]',
  /** Album (browse/MPRE…), artist (channel/UC…, browse/UC…) and playlist (playlist?list=…, browse/VL…) links. */
  collectionLink: 'a[href*="browse/"], a[href*="channel/"], a[href*="playlist?list="]',
  /** The ⋮ button on a result row. */
  rowMenu:
    'ytmusic-menu-renderer button, ytmusic-menu-renderer yt-icon-button, [aria-label="Action menu" i], [aria-label*="more actions" i]',
  /** Entries of the open ⋮ menu (matched by their English text). */
  menuItems:
    'ytmusic-menu-service-item-renderer, ytmusic-menu-navigation-item-renderer, ytmusic-toggle-menu-service-item-renderer, tp-yt-paper-listbox [role="menuitem"]',
  /** Search filter chips (Songs, Albums, Artists, …). */
  chips: 'ytmusic-chip-cloud-chip-renderer',
  /** Header of an album, artist or playlist page. */
  pageHeader:
    'ytmusic-responsive-header-renderer, ytmusic-immersive-header-renderer, ytmusic-detail-header-renderer, ytmusic-visual-header-renderer, ytmusic-editable-playlist-detail-header-renderer',
  headerPlay:
    'button[aria-label^="Shuffle" i], button[aria-label^="Play" i], [role="button"][aria-label^="Play" i], ytmusic-play-button-renderer',
  rowTitle: '.title-column .title, .title',
  rowSecondary: '.secondary-flex-columns, .subtitle',
  rowPlay: 'ytmusic-play-button-renderer',
  queueItems: 'ytmusic-player-queue-item',
  queueTitle: '.song-title',
  queueByline: '.byline',
  queueDuration: '.duration',
  queuePlay: 'ytmusic-play-button-renderer, .song-info',
} as const satisfies Record<string, Pick>;

/** The page is usable when these exist: playback and search. */
export const REQUIRED: Array<keyof typeof S> = ['video', 'searchInput'];

/** Player buttons; any that are missing are named in the session message. */
export const CONTROLS = ['playPause', 'next', 'previous', 'repeat'] as const;
export const CONTROL_NAMES: Record<(typeof CONTROLS)[number], string> = {
  playPause: 'play/pause',
  next: 'next',
  previous: 'previous',
  repeat: 'repeat',
};
