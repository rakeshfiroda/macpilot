import {
  COLLECTION_ID,
  OpError,
  TRACK_ID,
  type MediaSession,
  type ResultKind,
  type SearchItem,
  type SearchKind,
} from '../types';
import {
  deepQuery,
  deepQueryAll,
  resolve,
  resolveAll,
  structure,
  type Pick,
  type Scope,
} from './dom';
import { CONTROL_NAMES, CONTROLS, REQUIRED, S, SELECTORS_VERSION } from './selectors';

/**
 * YouTube Music adapter. It runs in the content script's isolated world and only uses the
 * page's own controls (clicks on its buttons and search box) and the standard media element.
 * It never reads cookies, calls YouTube endpoints, or touches page scripts.
 */
export interface PageEnv {
  doc: Document;
  win: Window;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Time the content script started; a page without its core parts after 15 s is incompatible. */
  startedAt: number;
}

export const INCOMPATIBLE_AFTER_MS = 15_000;
const TEXT_MAX = 300;

export function browserEnv(): PageEnv {
  return {
    doc: document,
    win: window,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    startedAt: Date.now(),
  };
}

// ---------- reading ----------

/** Truncate by code points so a surrogate pair is never split. */
export function clip(s: string | null | undefined, max = TEXT_MAX): string | null {
  if (s == null) return null;
  const t = s.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const cps = Array.from(t);
  return cps.length > max ? cps.slice(0, max).join('') : t;
}

function text(root: Scope | null, sel: Pick): string | null {
  return clip(root ? (resolve(root, sel)?.textContent ?? null) : null);
}

/** One page element by selector key, searched through shadow roots. */
function q<T extends Element = Element>(env: PageEnv, key: keyof typeof S): T | null {
  return resolve<T>(env.doc, S[key]);
}

export function httpsUrl(u: string | null | undefined): string | null {
  if (!u || u.length > 1024) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function video(env: PageEnv): HTMLVideoElement | null {
  const all = resolveAll(env.doc, S.video) as HTMLVideoElement[];
  return all.find((v) => v.currentSrc || v.src) ?? all[0] ?? null;
}

export function readRepeat(env: PageEnv): 'off' | 'all' | 'one' | null {
  const bar = q(env, 'controls');
  const attr = bar?.getAttribute('repeat-mode') ?? bar?.getAttribute('repeat-mode_');
  if (attr) {
    const a = attr.toUpperCase();
    if (a === 'NONE' || a === 'OFF') return 'off';
    if (a === 'ALL') return 'all';
    if (a === 'ONE') return 'one';
  }
  const btn = q(env, 'repeat');
  const label = (btn?.getAttribute('aria-label') ?? btn?.getAttribute('title') ?? '').toLowerCase();
  if (!label) return null;
  if (/\bone\b|\b1\b/.test(label)) return 'one';
  if (/\ball\b/.test(label)) return 'all';
  if (/\boff\b/.test(label)) return 'off';
  return null;
}

/** Largest https artwork from Media Session, falling back to the player bar image. */
function artwork(env: PageEnv): string | null {
  const md = env.win.navigator.mediaSession?.metadata;
  const list = md?.artwork ? Array.from(md.artwork) : [];
  const size = (s?: string) => {
    const m = /(\d+)x(\d+)/.exec(s ?? '');
    return m ? Number(m[1]) * Number(m[2]) : 0;
  };
  list.sort((a, b) => size(b.sizes) - size(a.sizes));
  for (const a of list) {
    const u = httpsUrl(a.src);
    if (u) return u;
  }
  const img = q<HTMLImageElement>(env, 'artwork');
  return httpsUrl(img?.getAttribute('src'));
}

function bylineParts(env: PageEnv): { artist: string | null; album: string | null } {
  const byline = text(env.doc, S.byline);
  if (!byline) return { artist: null, album: null };
  const parts = byline.split('•').map((p) => p.trim());
  return { artist: clip(parts[0]), album: clip(parts[1]) };
}

/** Playback and search are the core; player buttons are optional (see missingControls). */
export function compatible(env: PageEnv): boolean {
  return REQUIRED.every((k) => q(env, k) != null);
}

export function missingControls(env: PageEnv): string[] {
  return CONTROLS.filter((k) => q(env, k) == null).map((k) => CONTROL_NAMES[k]);
}

export function readSession(env: PageEnv): MediaSession {
  if (!compatible(env)) {
    const waiting = env.now() - env.startedAt < INCOMPATIBLE_AFTER_MS;
    return waiting
      ? { status: 'no_player', provider: 'youtube_music', message: 'YouTube Music is loading.' }
      : {
          status: 'incompatible',
          provider: 'youtube_music',
          message: 'This YouTube Music page is not recognised. Update MacPilot.',
        };
  }
  const v = video(env);
  const missing = missingControls(env);
  const md = env.win.navigator.mediaSession?.metadata ?? null;
  const fromBar = bylineParts(env);
  const title = clip(md?.title) ?? text(env.doc, S.title);
  const loaded = title != null;
  const duration = v && Number.isFinite(v.duration) && v.duration > 0 ? round1(v.duration) : null;
  const position =
    v && loaded && Number.isFinite(v.currentTime) ? round1(Math.max(0, v.currentTime)) : null;
  return {
    status: 'ready',
    provider: 'youtube_music',
    tabId: null,
    title,
    artist: clip(md?.artist) ?? fromBar.artist,
    album: clip(md?.album) ?? fromBar.album,
    artworkUrl: loaded ? artwork(env) : null,
    playing: !!(v && loaded && !v.paused && !v.ended),
    positionSeconds: position,
    durationSeconds: duration,
    positionAt: position == null ? null : env.now(),
    volume: null,
    shuffle: null,
    repeat: readRepeat(env),
    supports: {
      seek: true,
      volume: false,
      shuffle: false,
      repeat: q(env, 'repeat') != null,
      queue: true,
      search: true,
    },
    message: missing.length
      ? clip(`Some YouTube Music controls were not recognised: ${missing.join(', ')}.`)
      : null,
  };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const OUTLINE_MAX = 60;

/**
 * Structure of the player components: tags, ids, classes and roles. Labels (aria-label/title) are
 * included only inside the control buttons, where they name actions ("Next"), never song text.
 */
function outline(env: PageEnv): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  const parts: Array<[string, boolean]> = [
    ['ytmusic-wiz-player-controls', true],
    ['ytmusic-player-bar', true],
    ['ytmusic-track-info', false],
  ];
  for (const [tag, withLabels] of parts) {
    const host = deepQuery(env.doc, tag);
    if (!host) continue;
    for (const el of [host, ...deepQueryAll(host, '*')]) {
      if (out.length >= OUTLINE_MAX) return out;
      if (el.namespaceURI === SVG_NS) continue;
      const e: Record<string, string> = { tag: el.localName };
      if (el !== host) e.in = tag;
      if (el.id) e.id = el.id.slice(0, 40);
      const cls = Array.from(el.classList).slice(0, 3).join(' ');
      if (cls) e.class = cls.slice(0, 80);
      const role = el.getAttribute('role');
      if (role) e.role = role.slice(0, 20);
      if (withLabels) {
        const label = clip(el.getAttribute('aria-label') ?? el.getAttribute('title'), 40);
        if (label) e.label = label;
      }
      out.push(e);
    }
  }
  return out;
}

const PAGE_SPECIFIC = new Set<string>([
  'collectionLink',
  'rowMenu',
  'menuItems',
  'chips',
  'pageHeader',
  'headerPlay',
]);

export function diagnose(env: PageEnv): Record<string, unknown> {
  const found: Record<string, boolean> = {};
  for (const k of Object.keys(S) as Array<keyof typeof S>) {
    // Present only on some pages or while a menu is open; counted below instead.
    if (PAGE_SPECIFIC.has(k)) continue;
    found[k] = q(env, k) != null;
  }
  const atDocument = (sel: string) => env.doc.querySelector(sel) != null;
  const rowTags: Record<string, number> = {};
  for (const r of resultRows(q(env, 'searchPage') ?? env.doc))
    rowTags[r.localName] = (rowTags[r.localName] ?? 0) + 1;
  return {
    selectorsVersion: SELECTORS_VERSION,
    compatible: compatible(env),
    path: env.win.location.pathname,
    missing: Object.keys(found).filter((k) => !found[k]),
    found,
    documentLevel: {
      app: atDocument('ytmusic-app'),
      playerBar: atDocument('ytmusic-player-bar'),
      wiz: atDocument('ytmusic-wiz-player-controls'),
      video: atDocument('video'),
    },
    searchRowTags: rowTags,
    collectionLinks: deepQueryAll(env.doc, S.collectionLink).length,
    menuButtons: deepQueryAll(env.doc, S.rowMenu).length,
    chips: deepQueryAll(env.doc, S.chips).length,
    controls: outline(env),
    ...structure(env.doc),
  };
}

// ---------- search results and queue ----------

const DURATION = /(?:^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})(?=\s|$)/g;

export function parseDuration(s: string | null | undefined): number | null {
  if (!s) return null;
  const parts = s.trim().split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isInteger(n) || n < 0))
    return null;
  const secs = parts.reduce((acc, n) => acc * 60 + n, 0);
  return secs <= 86_400 ? secs : null;
}

function lastDuration(s: string): string | null {
  let last: string | null = null;
  for (const m of s.matchAll(DURATION)) last = m[1] ?? null;
  return last;
}

export function videoIdFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const id = new URL(href, 'https://music.youtube.com').searchParams.get('v');
    return id && TRACK_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Larger thumbnail from Google image URLs (`=w60-h60...`), unchanged otherwise. */
function biggerArt(u: string | null): string | null {
  return u ? u.replace(/=w\d+-h\d+/, '=w226-h226') : null;
}

function rowArtwork(row: Element): string | null {
  for (const img of deepQueryAll(row, 'img')) {
    const u = httpsUrl(img.getAttribute('src'));
    if (u) return biggerArt(u);
  }
  return null;
}

/** Parent element, stepping out of a shadow root to its host. */
function up(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function linkIds(scope: Element): Set<string | null> {
  return new Set(
    deepQueryAll(scope, S.rowLink).map((a) => videoIdFromHref(a.getAttribute('href'))),
  );
}

/**
 * The row around a song link when the result renderers are unknown: the nearest ancestor (at most
 * 6 up) with an image, else the nearest custom element, never one that holds another song's link.
 */
function linkRow(link: Element): Element {
  let custom: Element | null = null;
  let el: Element = link;
  for (let i = 0; i < 6; i++) {
    const parent = up(el);
    if (!parent || linkIds(parent).size > 1) break;
    el = parent;
    if (!custom && el.localName.includes('-') && el.localName !== 'yt-formatted-string')
      custom = el;
    if (deepQuery(el, 'img')) return el;
  }
  return custom ?? el;
}

/** Result rows: the known renderers, or rows derived from song links when those are not found.
 * With `collections`, rows that link to an album, artist or playlist count too. */
export function resultRows(root: Scope, collections = false): Element[] {
  const linkSel = collections ? `${S.rowLink}, ${S.collectionLink}` : S.rowLink;
  const known = deepQueryAll(root, S.resultRows).filter((r) => deepQuery(r, linkSel));
  if (known.length) return known;
  const rows: Element[] = [];
  const seen = new Set<Element>();
  for (const a of deepQueryAll(root, linkSel)) {
    if (!linkTarget(a.getAttribute('href'))) continue;
    const r = linkRow(a);
    if (!seen.has(r)) {
      seen.add(r);
      rows.push(r);
    }
  }
  return rows;
}

/** What a link points at: a song or video (watch), an album, an artist or a playlist. */
export function linkTarget(
  href: string | null | undefined,
): { kind: 'track' | 'album' | 'artist' | 'playlist'; id: string } | null {
  if (!href) return null;
  let u: URL;
  try {
    u = new URL(href, 'https://music.youtube.com/');
  } catch {
    return null;
  }
  if (u.pathname === '/watch') {
    const id = u.searchParams.get('v');
    return id && TRACK_ID.test(id) ? { kind: 'track', id } : null;
  }
  if (u.pathname === '/playlist') {
    const id = u.searchParams.get('list');
    return id && COLLECTION_ID.test(id) ? { kind: 'playlist', id } : null;
  }
  const m = /^\/(browse|channel)\/([^/?#]+)$/.exec(u.pathname);
  if (!m || !COLLECTION_ID.test(m[2]!)) return null;
  const id = m[2]!;
  if (m[1] === 'channel' || id.startsWith('UC')) return { kind: 'artist', id };
  if (id.startsWith('MPRE')) return { kind: 'album', id };
  if (id.startsWith('VL')) return { kind: 'playlist', id };
  return null;
}

/** The link that names the row: the one in its title, else its first song link, else its first
 * album/artist/playlist link (song rows also link to their artist, which must not win). */
function primaryLink(row: Element, collections: boolean): HTMLAnchorElement | null {
  const inTitle = deepQueryAll<HTMLAnchorElement>(row, S.rowTitle)
    .flatMap((t) =>
      t.localName === 'a' ? [t as HTMLAnchorElement] : deepQueryAll<HTMLAnchorElement>(t, 'a'),
    )
    .find((a) => linkTarget(a.getAttribute('href')));
  if (inTitle && (collections || linkTarget(inTitle.getAttribute('href'))?.kind === 'track'))
    return inTitle;
  const song = deepQuery<HTMLAnchorElement>(row, S.rowLink);
  if (song && videoIdFromHref(song.getAttribute('href'))) return song;
  if (!collections) return null;
  return (
    deepQueryAll<HTMLAnchorElement>(row, S.collectionLink).find((a) =>
      linkTarget(a.getAttribute('href')),
    ) ?? null
  );
}

const KIND_OF: Record<SearchKind, ResultKind[]> = {
  all: ['song', 'video', 'album', 'artist', 'playlist'],
  songs: ['song', 'video'],
  albums: ['album'],
  artists: ['artist'],
  playlists: ['playlist'],
};

/**
 * Search results as shown. Without `kind` (older phones) only songs are returned, without a
 * kind field, exactly as before. With `kind`, albums, artists and playlists are included and each
 * item says what it is.
 */
export function scrapeResults(env: PageEnv, max = 20, kind?: SearchKind): SearchItem[] {
  const root = q(env, 'searchPage') ?? env.doc;
  const collections = kind !== undefined;
  const allowed = new Set(KIND_OF[kind ?? 'songs']);
  const out: SearchItem[] = [];
  const seen = new Set<string>();
  for (const row of resultRows(root, collections)) {
    const link = primaryLink(row, collections);
    const target = linkTarget(link?.getAttribute('href'));
    if (!link || !target || seen.has(target.id)) continue;
    const title = text(row, S.rowTitle) ?? clip(link.textContent);
    if (!title) continue;
    const secondary =
      clip(deepQuery(row, S.rowSecondary)?.textContent) ??
      clip((row.textContent ?? '').replace(title, '').replace(/^\s*•\s*/, '')) ??
      '';
    const durText = target.kind === 'track' ? lastDuration(clip(row.textContent) ?? '') : null;
    const subtitle =
      clip(
        secondary
          .replace(durText ?? '\u0000', '')
          .replace(/\s*•\s*$/, '')
          .trim(),
      ) ?? '';
    const itemKind: ResultKind =
      target.kind === 'track' ? (/^\s*Video\b/.test(subtitle) ? 'video' : 'song') : target.kind;
    if (!allowed.has(itemKind)) continue;
    seen.add(target.id);
    const item: SearchItem = {
      id: target.id,
      title,
      subtitle,
      artworkUrl: rowArtwork(row),
      durationSeconds: parseDuration(durText),
    };
    if (collections) item.kind = itemKind;
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

export function queueItems(env: PageEnv): Element[] {
  return deepQueryAll(env.doc, S.queueItems).filter(
    (el) => !el.closest('[hidden]') && deepQuery(el, S.queueTitle) != null,
  );
}

export function scrapeQueue(env: PageEnv, max = 50) {
  return queueItems(env)
    .slice(0, max)
    .map((el, i) => ({
      id: `queue_${i}`,
      title: text(el, S.queueTitle) ?? '',
      subtitle: text(el, S.queueByline) ?? '',
      artworkUrl: rowArtwork(el),
      durationSeconds: parseDuration(text(el, S.queueDuration)),
      current:
        el.hasAttribute('selected') ||
        /^(playing|paused)$/.test(el.getAttribute('play-button-state') ?? ''),
    }));
}

// ---------- actions ----------

async function waitFor(
  env: PageEnv,
  cond: () => boolean,
  timeoutMs: number,
  step = 50,
): Promise<boolean> {
  const end = env.now() + timeoutMs;
  for (;;) {
    if (cond()) return true;
    if (env.now() >= end) return false;
    await env.sleep(step);
  }
}

function must<T extends Element>(env: PageEnv, key: keyof typeof S): T {
  const el = q<T>(env, key);
  if (!el) {
    const name = (CONTROL_NAMES as Record<string, string>)[key] ?? 'search';
    throw new OpError(
      'PAGE_INCOMPATIBLE',
      `MacPilot could not find the YouTube Music ${name} button. Update MacPilot.`,
    );
  }
  return el;
}

function isPlaying(env: PageEnv): boolean {
  const v = video(env);
  return !!v && !v.paused && !v.ended;
}

/** Make sure playback runs, reporting Chrome's autoplay block instead of guessing. */
async function ensurePlaying(env: PageEnv, waitMs: number): Promise<void> {
  if (await waitFor(env, () => isPlaying(env), waitMs)) return;
  const v = video(env);
  if (!v) throw new OpError('NO_TRACK', 'Nothing is loaded in YouTube Music yet.');
  try {
    await v.play();
  } catch (e) {
    if ((e as { name?: unknown } | null)?.name === 'NotAllowedError') {
      throw new OpError(
        'AUTOPLAY_BLOCKED',
        'Chrome blocked playback. Press play once on the Mac, or allow sound for music.youtube.com.',
      );
    }
    throw new OpError('PLAYBACK_FAILED', 'YouTube Music could not start playback.');
  }
  if (!(await waitFor(env, () => isPlaying(env), 1500))) {
    throw new OpError('PLAYBACK_FAILED', 'YouTube Music did not start playing.');
  }
}

function requireLoaded(env: PageEnv) {
  if (!compatible(env))
    throw new OpError('PAGE_INCOMPATIBLE', 'This YouTube Music page is not recognised.');
}

async function play(env: PageEnv) {
  requireLoaded(env);
  if (isPlaying(env)) return;
  if (!readSession(env).title)
    throw new OpError('NO_TRACK', 'Nothing is loaded. Search for a song first.');
  const button = q<HTMLElement>(env, 'playPause');
  button?.click();
  // Without a recognised button, the media element is started directly.
  await ensurePlaying(env, button ? 1500 : 0);
}

async function pause(env: PageEnv) {
  requireLoaded(env);
  if (!isPlaying(env)) return;
  const button = q<HTMLElement>(env, 'playPause');
  button?.click();
  if (!button || !(await waitFor(env, () => !isPlaying(env), 1500))) video(env)?.pause();
}

async function skip(env: PageEnv, key: 'next' | 'previous') {
  requireLoaded(env);
  const btn = must<HTMLElement>(env, key);
  if (btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true') {
    throw new OpError('NOT_AVAILABLE', 'YouTube Music has nothing to skip to.');
  }
  btn.click();
}

function seek(env: PageEnv, pos: number) {
  requireLoaded(env);
  const v = video(env);
  if (!v || !readSession(env).title) throw new OpError('NO_TRACK', 'Nothing is playing.');
  const max = Number.isFinite(v.duration) ? Math.max(0, v.duration - 1) : pos;
  v.currentTime = Math.min(Math.max(0, pos), max);
}

async function setRepeat(env: PageEnv, mode: 'off' | 'all' | 'one') {
  requireLoaded(env);
  const btn = must<HTMLElement>(env, 'repeat');
  for (let i = 0; i < 3; i++) {
    if (readRepeat(env) === mode) return;
    btn.click();
    await waitFor(env, () => readRepeat(env) === mode, 400, 50);
  }
  if (readRepeat(env) !== mode)
    throw new OpError('REPEAT_UNVERIFIED', 'Could not confirm the repeat mode.');
}

function currentQuery(env: PageEnv): string | null {
  try {
    const u = new URL(env.win.location.href);
    return u.pathname === '/search' ? u.searchParams.get('q') : null;
  } catch {
    return null;
  }
}

const CHIP_LABELS: Record<Exclude<SearchKind, 'all'>, RegExp> = {
  songs: /^songs$/i,
  albums: /^albums$/i,
  artists: /^artists$/i,
  playlists: /^(community |featured )?playlists$/i,
};

async function search(env: PageEnv, query: string, kind?: SearchKind): Promise<SearchItem[]> {
  requireLoaded(env);
  const max = kind === undefined ? 20 : 30;
  const scrape = (n = max) => scrapeResults(env, n, kind === undefined ? undefined : 'all');
  const input = must<HTMLInputElement>(env, 'searchInput');
  const before = scrape(3)
    .map((r) => r.id)
    .join(',');
  const sameQuery = currentQuery(env) === query;
  input.focus();
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      composed: true,
    }),
  );
  input.blur();
  const arrived = await waitFor(
    env,
    () => {
      if (currentQuery(env) !== query) return false;
      const ids = scrape(3).map((r) => r.id);
      return ids.length > 0 && (sameQuery || ids.join(',') !== before);
    },
    8000,
    150,
  );
  if (!arrived) {
    if (currentQuery(env) === query) return [];
    throw new OpError('SEARCH_FAILED', 'YouTube Music did not show search results.');
  }
  // One kind asked for: use YouTube Music's own filter chip when there is one, so the list is
  // complete; otherwise (or if it doesn't switch) filter the mixed results.
  if (kind && kind !== 'all') {
    const chip = deepQueryAll<HTMLElement>(env.doc, S.chips).find((c) =>
      CHIP_LABELS[kind].test((c.textContent ?? '').trim()),
    );
    if (chip) {
      chip.click();
      const want = new Set(KIND_OF[kind]);
      await waitFor(
        env,
        () => {
          const first = scrapeResults(env, 3, 'all');
          return first.length > 0 && first.every((r) => r.kind && want.has(r.kind));
        },
        5000,
        150,
      );
    }
  }
  // Rows render in batches; wait until the count settles briefly.
  let count = -1;
  await waitFor(
    env,
    () => {
      const n = scrape().length;
      const stable = n === count;
      count = n;
      return stable;
    },
    1500,
    200,
  );
  return scrapeResults(env, max, kind);
}

function titleMatches(env: PageEnv, expected: string | null): boolean {
  if (!expected) return false;
  return readSession(env).title?.toLowerCase() === expected.toLowerCase();
}

function urlVideoId(env: PageEnv): string | null {
  try {
    const u = new URL(env.win.location.href);
    return u.pathname === '/watch' ? u.searchParams.get('v') : null;
  } catch {
    return null;
  }
}

async function playTrack(env: PageEnv, trackId: string): Promise<'started' | 'navigating'> {
  requireLoaded(env);
  const qm = /^queue_(\d{1,2})$/.exec(trackId);
  if (qm) {
    const item = queueItems(env)[Number(qm[1])];
    if (!item) throw new OpError('TRACK_NOT_FOUND', 'That queue item is no longer there.');
    const title = text(item, S.queueTitle);
    const target = deepQuery<HTMLElement>(item, S.queuePlay) ?? (item as HTMLElement);
    target.click();
    if (!(await waitFor(env, () => titleMatches(env, title), 5000))) {
      throw new OpError('PLAYBACK_NOT_CONFIRMED', 'YouTube Music did not switch to that song.');
    }
    await ensurePlaying(env, 3000);
    return 'started';
  }
  const root = q(env, 'searchPage') ?? env.doc;
  let row: Element | null = null;
  let link: HTMLAnchorElement | null = null;
  for (const r of resultRows(root)) {
    const a = (deepQueryAll(r, S.rowLink) as HTMLAnchorElement[]).find(
      (x) => videoIdFromHref(x.getAttribute('href')) === trackId,
    );
    if (a) {
      row = r;
      link = a;
      break;
    }
  }
  if (!link || !row) {
    // Not on screen any more: open the song's page. The page reloads, so the result is reported
    // through the next state update rather than confirmed here.
    const url = `https://music.youtube.com/watch?v=${encodeURIComponent(trackId)}`;
    setTimeout(() => env.win.location.assign(url), 50);
    return 'navigating';
  }
  const title = text(row, S.rowTitle) ?? clip(link.textContent);
  const button = deepQuery<HTMLElement>(row, S.rowPlay) ?? link;
  button.click();
  if (!(await waitFor(env, () => urlVideoId(env) === trackId || titleMatches(env, title), 6000))) {
    throw new OpError('PLAYBACK_NOT_CONFIRMED', 'YouTube Music did not switch to that song.');
  }
  await ensurePlaying(env, 3000);
  return 'started';
}

/** The result row (search page) whose naming link points at `id`. */
function rowFor(env: PageEnv, id: string): { row: Element; link: HTMLAnchorElement } | null {
  const root = q(env, 'searchPage') ?? env.doc;
  for (const row of resultRows(root, true)) {
    const link = primaryLink(row, true);
    if (link && linkTarget(link.getAttribute('href'))?.id === id) return { row, link };
  }
  return null;
}

function collectionUrl(kind: 'album' | 'artist' | 'playlist', id: string): string {
  const base = 'https://music.youtube.com/';
  if (kind === 'playlist' && !id.startsWith('VL'))
    return `${base}playlist?list=${encodeURIComponent(id)}`;
  if (kind === 'artist') return `${base}channel/${encodeURIComponent(id)}`;
  return `${base}browse/${encodeURIComponent(id)}`;
}

/** The Play button (Shuffle for artists) in the header of the page that is open now. */
function headerPlay(env: PageEnv, kind: 'album' | 'artist' | 'playlist'): HTMLElement | null {
  for (const header of deepQueryAll(env.doc, S.pageHeader)) {
    const buttons = deepQueryAll<HTMLElement>(header, S.headerPlay);
    const label = (b: HTMLElement) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
    const pick =
      (kind === 'artist' ? buttons.find((b) => /^shuffle/i.test(label(b))) : undefined) ??
      buttons.find((b) => /^play/i.test(label(b))) ??
      buttons.find((b) => b.localName === 'ytmusic-play-button-renderer');
    if (pick) return pick;
  }
  return null;
}

async function playCollection(
  env: PageEnv,
  kind: 'album' | 'artist' | 'playlist',
  id: string,
): Promise<'started' | 'navigating'> {
  requireLoaded(env);
  const found = rowFor(env, id);
  if (!found) {
    // Not on screen: open its page. The page reloads, so the result shows in the next update.
    const url = collectionUrl(kind, id);
    setTimeout(() => env.win.location.assign(url), 50);
    return 'navigating';
  }
  // Clicking the link opens the page inside YouTube Music, so this script keeps running.
  found.link.click();
  let button: HTMLElement | null = null;
  const opened = await waitFor(
    env,
    () => env.win.location.href.includes(id) && (button = headerPlay(env, kind)) !== null,
    8000,
    150,
  );
  if (!opened || !button) {
    throw new OpError(
      'PAGE_INCOMPATIBLE',
      `MacPilot could not find the Play button on the ${kind} page. Update MacPilot.`,
    );
  }
  (button as HTMLElement).click();
  await ensurePlaying(env, 4000);
  return 'started';
}

const MENU_LABEL = { next: 'Play next', end: 'Add to queue' } as const;

function visibleMenuItems(env: PageEnv): HTMLElement[] {
  return deepQueryAll<HTMLElement>(env.doc, S.menuItems).filter(
    (el) => !el.closest('[hidden], [aria-hidden="true"]'),
  );
}

async function queueAdd(env: PageEnv, trackId: string, position: 'next' | 'end'): Promise<boolean> {
  requireLoaded(env);
  const found = rowFor(env, trackId);
  if (!found) {
    throw new OpError('TRACK_NOT_FOUND', 'That song is no longer on screen. Search again.');
  }
  const menu = deepQuery<HTMLElement>(found.row, S.rowMenu);
  if (!menu) {
    throw new OpError(
      'PAGE_INCOMPATIBLE',
      'MacPilot could not find the song’s menu. Update MacPilot.',
    );
  }
  const before = queueItems(env).length;
  menu.click();
  if (!(await waitFor(env, () => visibleMenuItems(env).length > 0, 2500, 100))) {
    throw new OpError('PAGE_INCOMPATIBLE', 'The song’s menu did not open. Update MacPilot.');
  }
  const label = MENU_LABEL[position];
  const item = visibleMenuItems(env).find((el) => (el.textContent ?? '').trim() === label);
  if (!item) {
    env.doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    throw new OpError(
      'LANGUAGE_UNSUPPORTED',
      'Play next and Add to queue work when YouTube Music is in English.',
    );
  }
  // The clickable part may be an inner element; clicks bubble to the item's handler either way.
  (deepQuery<HTMLElement>(item, 'tp-yt-paper-item, a, button') ?? item).click();
  return waitFor(env, () => queueItems(env).length > before, 3000, 150);
}

// ---------- dispatch ----------

function num(params: Record<string, unknown>, key: string, min: number, max: number): number {
  const v = params[key];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new OpError('INVALID_PARAMS', `${key} is out of range.`);
  }
  return v;
}

export async function runOp(
  env: PageEnv,
  op: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  switch (op) {
    case 'media.play':
      await play(env);
      return { accepted: true };
    case 'media.pause':
      await pause(env);
      return { accepted: true };
    case 'media.toggle':
      if (isPlaying(env)) await pause(env);
      else await play(env);
      return { accepted: true };
    case 'media.next':
      await skip(env, 'next');
      return { accepted: true };
    case 'media.previous':
      await skip(env, 'previous');
      return { accepted: true };
    case 'media.seek':
      seek(env, num(params, 'positionSeconds', 0, 86_400));
      return { accepted: true };
    case 'media.setRepeat': {
      const mode = params.mode;
      if (mode !== 'off' && mode !== 'all' && mode !== 'one')
        throw new OpError('INVALID_PARAMS', 'Unknown repeat mode.');
      await setRepeat(env, mode);
      return { accepted: true };
    }
    case 'media.setShuffle':
      throw new OpError('UNSUPPORTED', 'YouTube Music shuffle cannot be controlled yet.');
    case 'media.setVolume':
      throw new OpError('UNSUPPORTED', 'Use the Mac volume; player volume is not supported.');
    case 'media.search': {
      const query = params.query;
      if (typeof query !== 'string' || query.trim().length === 0 || query.length > 200) {
        throw new OpError('INVALID_PARAMS', 'Search text is empty or too long.');
      }
      const kind = params.kind;
      if (kind !== undefined && !(typeof kind === 'string' && kind in KIND_OF))
        throw new OpError('INVALID_PARAMS', 'Unknown result kind.');
      return { results: await search(env, query.trim(), kind as SearchKind | undefined) };
    }
    case 'media.playCollection': {
      const kind = params.kind;
      const id = params.id;
      if (kind !== 'album' && kind !== 'artist' && kind !== 'playlist')
        throw new OpError('INVALID_PARAMS', 'Unknown collection kind.');
      if (typeof id !== 'string' || !COLLECTION_ID.test(id))
        throw new OpError('INVALID_PARAMS', 'Invalid album, artist or playlist.');
      return { status: await playCollection(env, kind, id) };
    }
    case 'media.queueAdd': {
      const id = params.trackId;
      const position = params.position;
      if (typeof id !== 'string' || !TRACK_ID.test(id))
        throw new OpError('INVALID_PARAMS', 'Invalid track.');
      if (position !== 'next' && position !== 'end')
        throw new OpError('INVALID_PARAMS', 'Choose next or end.');
      return { confirmed: await queueAdd(env, id, position) };
    }
    case 'media.playTrack': {
      const id = params.trackId;
      if (typeof id !== 'string' || !TRACK_ID.test(id))
        throw new OpError('INVALID_PARAMS', 'Invalid track.');
      await playTrack(env, id);
      return { accepted: true };
    }
    case 'media.getQueue':
      requireLoaded(env);
      return { items: scrapeQueue(env) };
    default:
      throw new OpError('UNSUPPORTED', 'This action is not supported on YouTube Music.');
  }
}
