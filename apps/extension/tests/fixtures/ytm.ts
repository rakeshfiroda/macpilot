/**
 * Hand-written model of YouTube Music's page (custom element names and classes as they
 * appear in its DOM). It is not a copy of the page; real-page behaviour is checked on device.
 */
export const PAGE = `
<ytmusic-app>
  <ytmusic-search-box><input id="input" type="text" /></ytmusic-search-box>
  <ytmusic-search-page></ytmusic-search-page>
  <ytmusic-player><video src="blob:https://music.youtube.com/x"></video></ytmusic-player>
  <ytmusic-player-queue>
    <ytmusic-player-queue-item selected play-button-state="playing">
      <img src="https://lh3.googleusercontent.com/q1=w60-h60" />
      <div class="song-info"><span class="song-title">Song One</span><span class="byline">Artist A</span></div>
      <span class="duration">3:05</span>
    </ytmusic-player-queue-item>
    <ytmusic-player-queue-item play-button-state="default">
      <img src="https://lh3.googleusercontent.com/q2=w60-h60" />
      <div class="song-info"><span class="song-title">Song Two</span><span class="byline">Artist B</span></div>
      <span class="duration">4:10</span>
    </ytmusic-player-queue-item>
  </ytmusic-player-queue>
  <ytmusic-player-bar repeat-mode="NONE">
    <div class="thumbnail"><img src="https://lh3.googleusercontent.com/now=w60-h60" /></div>
    <yt-formatted-string class="title">Song One</yt-formatted-string>
    <span class="byline">Artist A • Album A • 2024</span>
    <tp-yt-paper-icon-button class="previous-button"></tp-yt-paper-icon-button>
    <tp-yt-paper-icon-button id="play-pause-button"></tp-yt-paper-icon-button>
    <tp-yt-paper-icon-button class="next-button"></tp-yt-paper-icon-button>
    <tp-yt-paper-icon-button class="repeat" aria-label="Repeat off"></tp-yt-paper-icon-button>
  </ytmusic-player-bar>
</ytmusic-app>`;

let current: Mode = 'light';

export function resultRow(id: string, title: string, secondary: string, duration = '') {
  if (current === 'wiz') {
    // Newer layout as far as known: no recognised row renderer, just a link inside a row.
    return `
  <div class="row-x">
    <img src="https://lh3.googleusercontent.com/${id}=w60-h60-l90-rj" />
    <ytmusic-play-button-renderer data-id="${id}"></ytmusic-play-button-renderer>
    <a href="watch?v=${id}&list=RD">${title}</a>
    <span>${secondary}</span>
    <span>${duration}</span>
  </div>`;
  }
  return `
  <ytmusic-responsive-list-item-renderer>
    <img src="https://lh3.googleusercontent.com/${id}=w60-h60-l90-rj" />
    <ytmusic-play-button-renderer data-id="${id}"></ytmusic-play-button-renderer>
    <div class="title-column"><yt-formatted-string class="title"><a href="watch?v=${id}&list=RD">${title}</a></yt-formatted-string></div>
    <div class="secondary-flex-columns">${secondary}</div>
    <div class="fixed-columns">${duration}</div>
  </ytmusic-responsive-list-item-renderer>`;
}

/** The newer player: controls labelled by action, track info in its own element. */
const WIZ = `
  <ytmusic-track-info>
    <img src="https://lh3.googleusercontent.com/now=w60-h60" />
    <span class="title">Song One</span>
    <span class="subtitle">Artist A • Album A • 2024</span>
  </ytmusic-track-info>
  <ytmusic-wiz-player-controls>
    <button aria-label="Shuffle"><svg><path d="M0 0"></path></svg></button>
    <button aria-label="Previous"></button>
    <button id="wiz-play" aria-label="Play"></button>
    <button aria-label="Next"></button>
    <button aria-label="Repeat off"></button>
  </ytmusic-wiz-player-controls>`;

export type Mode = 'light' | 'shadow' | 'closed' | 'wiz';

/**
 * Mount PAGE. In shadow modes `ytmusic-app` keeps its content in a shadow root (closed in
 * 'closed' mode, reachable only through a stubbed chrome.dom), and the player bar and search box
 * have their own open shadow roots, as a shadow-DOM build of YouTube Music would.
 */
export function mount(mode: Mode) {
  const g = globalThis as { chrome?: unknown };
  g.chrome = undefined;
  current = mode;
  document.body.innerHTML = PAGE;
  if (mode === 'wiz') {
    document.querySelector('ytmusic-player-bar')!.outerHTML = WIZ;
    return;
  }
  if (mode === 'light') return;
  const app = document.querySelector('ytmusic-app')!;
  const kids = Array.from(app.childNodes);
  const root = app.attachShadow({ mode: mode === 'closed' ? 'closed' : 'open' });
  root.append(...kids);
  for (const tag of ['ytmusic-player-bar', 'ytmusic-search-box']) {
    const host = root.querySelector(tag)!;
    const inner = Array.from(host.childNodes);
    host.attachShadow({ mode: 'open' }).append(...inner);
  }
  if (mode === 'closed') {
    g.chrome = {
      dom: { openOrClosedShadowRoot: (el: Element) => (el === app ? root : el.shadowRoot) },
    };
  }
}

/** The player's parts in whichever layout is mounted (searched through shadow roots). */
export function ctl(resolve: (chain: string[]) => Element | null) {
  const wiz = current === 'wiz';
  const bar = (sel: string) => resolve(['ytmusic-player-bar', sel]) as HTMLElement;
  const w = (sel: string) => resolve(['ytmusic-wiz-player-controls', sel]) as HTMLElement;
  return {
    wiz,
    bar: () => resolve([wiz ? 'ytmusic-wiz-player-controls' : 'ytmusic-player-bar']) as HTMLElement,
    playPause: () => (wiz ? w('#wiz-play') : bar('#play-pause-button')),
    next: () => (wiz ? w('[aria-label="Next"]') : bar('.next-button')),
    previous: () => (wiz ? w('[aria-label="Previous"]') : bar('.previous-button')),
    repeat: () => (wiz ? w('[aria-label^="Repeat"]') : bar('.repeat')),
    title: () => (wiz ? resolve(['ytmusic-track-info', '.title']) : bar('.title')) as HTMLElement,
    art: () => (wiz ? resolve(['ytmusic-track-info', 'img']) : bar('img')) as HTMLElement,
  };
}

/** An album, artist or playlist result: its title links to the collection's page. */
export function collectionRow(href: string, title: string, secondary: string) {
  if (current === 'wiz') {
    return `
  <div class="row-x">
    <img src="https://lh3.googleusercontent.com/c=w60-h60" />
    <a href="${href}">${title}</a>
    <span>${secondary}</span>
  </div>`;
  }
  return `
  <ytmusic-responsive-list-item-renderer>
    <img src="https://lh3.googleusercontent.com/c=w60-h60" />
    <div class="title-column"><yt-formatted-string class="title"><a href="${href}">${title}</a></yt-formatted-string></div>
    <div class="secondary-flex-columns">${secondary}</div>
  </ytmusic-responsive-list-item-renderer>`;
}

/** A song row that also links to its artist, as YouTube Music's song rows do. */
export function songRowWithArtist(id: string, title: string, artist: string) {
  if (current === 'wiz') {
    return `
  <div class="row-x">
    <img src="https://lh3.googleusercontent.com/${id}=w60-h60" />
    <a href="watch?v=${id}">${title}</a>
    <span>Song • <a href="channel/UCartist0001">${artist}</a></span>
    <span>3:00</span>
  </div>`;
  }
  return `
  <ytmusic-responsive-list-item-renderer>
    <img src="https://lh3.googleusercontent.com/${id}=w60-h60" />
    <div class="title-column"><yt-formatted-string class="title"><a href="watch?v=${id}">${title}</a></yt-formatted-string></div>
    <div class="secondary-flex-columns">Song • <a href="channel/UCartist0001">${artist}</a></div>
    <div class="fixed-columns">3:00</div>
  </ytmusic-responsive-list-item-renderer>`;
}

/** Search filter chips, as on the results page. */
export const CHIPS = ['Songs', 'Videos', 'Albums', 'Artists', 'Community playlists']
  .map((c) => `<ytmusic-chip-cloud-chip-renderer>${c}</ytmusic-chip-cloud-chip-renderer>`)
  .join('');

/** The ⋮ menu of a row; `items` are the entries the popup shows once it opens. */
export function rowMenu() {
  return `<ytmusic-menu-renderer><button aria-label="Action menu"></button></ytmusic-menu-renderer>`;
}

/** The popup YouTube Music shows at document level once a ⋮ menu opens. */
export function menuPopup(items: string[]) {
  return `<ytmusic-menu-popup-renderer><tp-yt-paper-listbox>${items
    .map(
      (t) =>
        `<ytmusic-menu-service-item-renderer><tp-yt-paper-item>${t}</tp-yt-paper-item></ytmusic-menu-service-item-renderer>`,
    )
    .join('')}</tp-yt-paper-listbox></ytmusic-menu-popup-renderer>`;
}

/** An album/artist/playlist page header with its Play (and Shuffle) buttons. */
export function collectionHeader(withShuffle = false) {
  return `<ytmusic-responsive-header-renderer>
    <h2>Header</h2>
    ${withShuffle ? '<button aria-label="Shuffle"></button>' : ''}
    <button aria-label="Play all"></button>
  </ytmusic-responsive-header-renderer>`;
}
