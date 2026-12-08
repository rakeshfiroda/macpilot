import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OpError } from '../lib/types';
import {
  INCOMPATIBLE_AFTER_MS,
  clip,
  diagnose,
  linkTarget,
  parseDuration,
  readRepeat,
  readSession,
  runOp,
  scrapeQueue,
  scrapeResults,
  videoIdFromHref,
  type PageEnv,
} from '../lib/ytm/adapter';
import { deepQuery, deepQueryAll, invalidateShadowCache, resolve } from '../lib/ytm/dom';
import {
  CHIPS,
  collectionHeader,
  collectionRow,
  ctl as layout,
  menuPopup,
  mount,
  resultRow,
  rowMenu,
  songRowWithArtist,
  type Mode,
} from './fixtures/ytm';

/** Test lookups that see through shadow roots ('ytmusic-player-bar x' crosses the bar's root). */
function $<T extends Element = HTMLElement>(sel: string): T {
  const bar = 'ytmusic-player-bar ';
  const el = sel.startsWith(bar)
    ? resolve(document, ['ytmusic-player-bar', sel.slice(bar.length)])
    : deepQuery(document, sel);
  return el as T;
}
const $$ = (sel: string) => deepQueryAll(document, sel) as HTMLElement[];
const ctl = () => layout((chain) => resolve(document, chain));

let clock = 1_000_000;
let env: PageEnv;
let v: HTMLVideoElement;
let paused = true;

function setUrl(path: string) {
  window.history.replaceState(null, '', path);
}

describe.each<Mode>(['light', 'shadow', 'closed', 'wiz'])('%s DOM', (mode) => {
  beforeEach(() => {
    mount(mode);
    invalidateShadowCache();
    setUrl('/');
    clock = 1_000_000;
    paused = true;
    v = $('video')!;
    Object.defineProperty(v, 'paused', { get: () => paused, configurable: true });
    Object.defineProperty(v, 'duration', { value: 185, configurable: true });
    Object.defineProperty(v, 'currentTime', { value: 42.37, writable: true, configurable: true });
    v.play = vi.fn(async () => {
      paused = false;
    });
    v.pause = vi.fn(() => {
      paused = true;
    });
    ctl()
      .playPause()
      .addEventListener('click', () => {
        paused = !paused;
      });
    env = {
      doc: document,
      win: window,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      startedAt: clock,
    };
  });

  describe('readSession', () => {
    it('reads now playing from the player bar', () => {
      const s = readSession(env);
      expect(s).toMatchObject({
        status: 'ready',
        provider: 'youtube_music',
        title: 'Song One',
        artist: 'Artist A',
        album: 'Album A',
        artworkUrl: 'https://lh3.googleusercontent.com/now=w60-h60',
        playing: false,
        positionSeconds: 42.4,
        durationSeconds: 185,
        positionAt: clock,
        repeat: 'off',
        volume: null,
        shuffle: null,
      });
      expect(s.supports).toEqual({
        seek: true,
        volume: false,
        shuffle: false,
        repeat: true,
        queue: true,
        search: true,
      });
    });

    it('is loading, then incompatible, without video and search', () => {
      $('video')!.remove();
      $('ytmusic-search-box')!.remove();
      expect(readSession(env).status).toBe('no_player');
      clock += INCOMPATIBLE_AFTER_MS;
      expect(readSession(env).status).toBe('incompatible');
    });

    it('reports no track when nothing is loaded', () => {
      ctl().title().textContent = '';
      const s = readSession(env);
      expect(s.title).toBeNull();
      expect(s.positionSeconds).toBeNull();
      expect(s.artworkUrl).toBeNull();
    });

    it('rejects non-https artwork', () => {
      ctl().art().setAttribute('src', 'http://x.test/a.jpg');
      expect(readSession(env).artworkUrl).toBeNull();
    });
  });

  describe('helpers', () => {
    it('clips by code point and collapses whitespace', () => {
      expect(clip('  a   b ')).toBe('a b');
      expect(clip('😀😀😀', 2)).toBe('😀😀');
      expect(clip('   ')).toBeNull();
    });
    it('parses durations', () => {
      expect(parseDuration('3:05')).toBe(185);
      expect(parseDuration('1:02:03')).toBe(3723);
      expect(parseDuration('abc')).toBeNull();
    });
    it('extracts only valid video ids', () => {
      expect(videoIdFromHref('watch?v=dQw4w9WgXcQ&list=x')).toBe('dQw4w9WgXcQ');
      expect(videoIdFromHref('watch?v=<script>')).toBeNull();
      expect(videoIdFromHref('browse/UC123')).toBeNull();
    });
    it('reads repeat from the attribute, then the label', () => {
      const bar = ctl().bar();
      bar.setAttribute('repeat-mode', 'ONE');
      expect(readRepeat(env)).toBe('one');
      bar.removeAttribute('repeat-mode');
      ctl().repeat().setAttribute('aria-label', 'Repeat all');
      expect(readRepeat(env)).toBe('all');
    });
  });

  describe('search', () => {
    function answerSearch(rows: string) {
      $('#input')!.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key !== 'Enter') return;
        const q = ($('#input') as HTMLInputElement).value;
        setUrl(`/search?q=${encodeURIComponent(q)}`);
        $('ytmusic-search-page')!.innerHTML = rows;
      });
    }

    it('types into the search box and scrapes results', async () => {
      answerSearch(
        resultRow('aaaaaaaaaaa', 'First', 'Song • Artist X • Album', '3:21') +
          resultRow('bbbbbbbbbbb', 'Second', 'Artist Y') +
          resultRow('aaaaaaaaaaa', 'Duplicate', 'Artist X') +
          '<ytmusic-responsive-list-item-renderer><a href="browse/UCx">Artist</a></ytmusic-responsive-list-item-renderer>',
      );
      const r = await runOp(env, 'media.search', { query: '  first song ' });
      expect(window.location.search).toBe('?q=first%20song');
      expect(r.results).toEqual([
        {
          id: 'aaaaaaaaaaa',
          title: 'First',
          subtitle: 'Song • Artist X • Album',
          artworkUrl: 'https://lh3.googleusercontent.com/aaaaaaaaaaa=w226-h226-l90-rj',
          durationSeconds: 201,
        },
        {
          id: 'bbbbbbbbbbb',
          title: 'Second',
          subtitle: 'Artist Y',
          artworkUrl: 'https://lh3.googleusercontent.com/bbbbbbbbbbb=w226-h226-l90-rj',
          durationSeconds: null,
        },
      ]);
    });

    it('fails when results never appear', async () => {
      await expect(runOp(env, 'media.search', { query: 'x' })).rejects.toMatchObject({
        code: 'SEARCH_FAILED',
      });
    });

    it('returns no results for an empty results page', async () => {
      answerSearch('');
      await expect(runOp(env, 'media.search', { query: 'nothing' })).resolves.toEqual({
        results: [],
      });
    });

    it('validates the query', async () => {
      await expect(runOp(env, 'media.search', { query: '' })).rejects.toMatchObject({
        code: 'INVALID_PARAMS',
      });
      await expect(runOp(env, 'media.search', { query: 'x'.repeat(201) })).rejects.toBeInstanceOf(
        OpError,
      );
    });

    it('caps results at 20', () => {
      $('ytmusic-search-page')!.innerHTML = Array.from({ length: 30 }, (_, i) =>
        resultRow(`id_${String(i).padStart(8, '0')}`, `T${i}`, 'A'),
      ).join('');
      expect(scrapeResults(env)).toHaveLength(20);
    });
  });

  describe('playback', () => {
    it('plays a search result by clicking its play button and confirms it', async () => {
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      $('ytmusic-play-button-renderer')!.addEventListener('click', () => {
        setUrl('/watch?v=ccccccccccc');
        ctl().title().textContent = 'Third';
        paused = false;
      });
      await expect(runOp(env, 'media.playTrack', { trackId: 'ccccccccccc' })).resolves.toEqual({
        accepted: true,
      });
      expect(readSession(env)).toMatchObject({ title: 'Third', playing: true });
    });

    it('reports autoplay blocks instead of claiming success', async () => {
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      $('ytmusic-play-button-renderer')!.addEventListener('click', () => {
        setUrl('/watch?v=ccccccccccc');
      });
      v.play = vi.fn(async () => {
        throw new DOMException('blocked', 'NotAllowedError');
      });
      await expect(runOp(env, 'media.playTrack', { trackId: 'ccccccccccc' })).rejects.toMatchObject(
        {
          code: 'AUTOPLAY_BLOCKED',
        },
      );
    });

    it('reports when the song never switched', async () => {
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      await expect(runOp(env, 'media.playTrack', { trackId: 'ccccccccccc' })).rejects.toMatchObject(
        {
          code: 'PLAYBACK_NOT_CONFIRMED',
        },
      );
    });

    it('plays, pauses and toggles with the play button', async () => {
      await runOp(env, 'media.play', {});
      expect(paused).toBe(false);
      await runOp(env, 'media.toggle', {});
      expect(paused).toBe(true);
      await runOp(env, 'media.pause', {});
      expect(paused).toBe(true);
    });

    it('clicks next and previous, and refuses disabled buttons', async () => {
      const next = vi.fn();
      ctl().next().addEventListener('click', next);
      await runOp(env, 'media.next', {});
      expect(next).toHaveBeenCalledOnce();
      ctl().previous().setAttribute('aria-disabled', 'true');
      await expect(runOp(env, 'media.previous', {})).rejects.toMatchObject({
        code: 'NOT_AVAILABLE',
      });
    });

    it('seeks within the track', async () => {
      await runOp(env, 'media.seek', { positionSeconds: 9999 });
      expect(v.currentTime).toBe(184);
      await expect(runOp(env, 'media.seek', { positionSeconds: -1 })).rejects.toMatchObject({
        code: 'INVALID_PARAMS',
      });
    });

    it('cycles repeat until the mode matches', async () => {
      const bar = ctl().bar();
      const button = ctl().repeat();
      const order = ['NONE', 'ALL', 'ONE'];
      const labels = ['Repeat off', 'Repeat all', 'Repeat one'];
      button.addEventListener('click', () => {
        if (ctl().wiz) {
          const i = labels.indexOf(button.getAttribute('aria-label')!);
          button.setAttribute('aria-label', labels[(i + 1) % 3]!);
        } else {
          bar.setAttribute(
            'repeat-mode',
            order[(order.indexOf(bar.getAttribute('repeat-mode')!) + 1) % 3]!,
          );
        }
      });
      await runOp(env, 'media.setRepeat', { mode: 'one' });
      expect(readRepeat(env)).toBe('one');
    });

    it('marks shuffle and player volume unsupported', async () => {
      await expect(runOp(env, 'media.setShuffle', { enabled: true })).rejects.toMatchObject({
        code: 'UNSUPPORTED',
      });
      await expect(runOp(env, 'media.setVolume', { volume: 10 })).rejects.toMatchObject({
        code: 'UNSUPPORTED',
      });
    });
  });

  describe('queue', () => {
    it('lists queue items with stable ids', () => {
      expect(scrapeQueue(env)).toEqual([
        {
          id: 'queue_0',
          title: 'Song One',
          subtitle: 'Artist A',
          artworkUrl: 'https://lh3.googleusercontent.com/q1=w226-h226',
          durationSeconds: 185,
          current: true,
        },
        {
          id: 'queue_1',
          title: 'Song Two',
          subtitle: 'Artist B',
          artworkUrl: 'https://lh3.googleusercontent.com/q2=w226-h226',
          durationSeconds: 250,
          current: false,
        },
      ]);
    });

    it('plays a queue item', async () => {
      $$('.song-info')[1]!.addEventListener('click', () => {
        ctl().title().textContent = 'Song Two';
        paused = false;
      });
      await expect(runOp(env, 'media.playTrack', { trackId: 'queue_1' })).resolves.toEqual({
        accepted: true,
      });
      await expect(runOp(env, 'media.playTrack', { trackId: 'queue_9' })).rejects.toMatchObject({
        code: 'TRACK_NOT_FOUND',
      });
    });
  });

  describe('without recognised player buttons', () => {
    beforeEach(() => {
      for (const b of [ctl().playPause(), ctl().next(), ctl().previous(), ctl().repeat()])
        b.remove();
    });

    it('stays ready and names what is missing', () => {
      const s = readSession(env);
      expect(s.status).toBe('ready');
      expect(s.title).toBe('Song One');
      expect(s.message).toBe(
        'Some YouTube Music controls were not recognised: play/pause, next, previous, repeat.',
      );
      expect(s.supports?.repeat).toBe(false);
    });

    it('plays and pauses through the media element', async () => {
      await runOp(env, 'media.play', {});
      expect(v.play).toHaveBeenCalled();
      expect(paused).toBe(false);
      await runOp(env, 'media.pause', {});
      expect(v.pause).toHaveBeenCalled();
      expect(paused).toBe(true);
    });

    it('refuses next with a clear error', async () => {
      await expect(runOp(env, 'media.next', {})).rejects.toMatchObject({
        code: 'PAGE_INCOMPATIBLE',
        message: 'MacPilot could not find the YouTube Music next button. Update MacPilot.',
      });
    });
  });

  describe('diagnose', () => {
    it('reports structure, the player outline, and no song text', () => {
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      const d = diagnose(env) as {
        compatible: boolean;
        path: string;
        missing: string[];
        found: Record<string, boolean>;
        documentLevel: { playerBar: boolean; wiz: boolean };
        controls: Array<Record<string, string>>;
        searchRowTags: Record<string, number>;
        shadowRoots: number;
        ytmusicTags: string[];
      };
      expect(d.compatible).toBe(true);
      expect(d.missing).toEqual(mode === 'wiz' ? ['resultRows'] : ['trackInfo', 'shuffle']);
      expect(d.found.controls).toBe(true);
      expect(d.documentLevel.playerBar).toBe(mode === 'light');
      expect(d.documentLevel.wiz).toBe(mode === 'wiz');
      expect(d.shadowRoots).toBe(mode === 'light' || mode === 'wiz' ? 0 : 3);
      expect(d.ytmusicTags).toContain(
        mode === 'wiz' ? 'ytmusic-wiz-player-controls' : 'ytmusic-player-bar',
      );
      expect(Object.values(d.searchRowTags)).toEqual([1]);
      if (mode === 'wiz') {
        expect(d.controls).toContainEqual({
          tag: 'button',
          in: 'ytmusic-wiz-player-controls',
          label: 'Next',
        });
        expect(d.controls.some((e) => e.tag === 'path')).toBe(false);
      }
      expect(d.path).toBe('/');
      const json = JSON.stringify(d);
      for (const t of ['Song One', 'Artist A', 'Third']) expect(json).not.toContain(t);
    });
  });
  describe('albums, artists and playlists', () => {
    const MIXED = () =>
      songRowWithArtist('aaaaaaaaaaa', 'Yellow', 'Coldplay') +
      resultRow('vvvvvvvvvvv', 'Yellow (Live)', 'Video • Coldplay', '4:30') +
      collectionRow('browse/MPREb_album01', 'Parachutes', 'Album • Coldplay • 2000') +
      collectionRow('channel/UCartist0001', 'Coldplay', 'Artist • 30M subscribers') +
      collectionRow('playlist?list=PLmix0001', 'This Is Coldplay', 'Playlist • YouTube Music') +
      collectionRow('browse/VLPLother01', 'Coldplay Hits', 'Playlist • Someone');

    function answer(rows: string, chipRows?: Record<string, string>) {
      $('#input')!.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key !== 'Enter') return;
        const q = ($('#input') as HTMLInputElement).value;
        setUrl(`/search?q=${encodeURIComponent(q)}`);
        $('ytmusic-search-page')!.innerHTML = (chipRows ? CHIPS : '') + rows;
        if (!chipRows) return;
        for (const chip of $$('ytmusic-chip-cloud-chip-renderer')) {
          chip.addEventListener('click', () => {
            const label = chip.textContent ?? '';
            $('ytmusic-search-page')!.innerHTML = CHIPS + (chipRows[label] ?? '');
          });
        }
      });
    }

    it('classifies links', () => {
      expect(linkTarget('watch?v=aaaaaaaaaaa&list=RD')).toEqual({
        kind: 'track',
        id: 'aaaaaaaaaaa',
      });
      expect(linkTarget('browse/MPREb_x1')).toEqual({ kind: 'album', id: 'MPREb_x1' });
      expect(linkTarget('channel/UCabc')).toEqual({ kind: 'artist', id: 'UCabc' });
      expect(linkTarget('browse/UCabc')).toEqual({ kind: 'artist', id: 'UCabc' });
      expect(linkTarget('playlist?list=PLx')).toEqual({ kind: 'playlist', id: 'PLx' });
      expect(linkTarget('browse/VLPLx')).toEqual({ kind: 'playlist', id: 'VLPLx' });
      expect(linkTarget('browse/FEmusic_home')).toBeNull();
      expect(linkTarget('playlist?list=bad id')).toBeNull();
      expect(linkTarget('https://evil.example/browse/MPREb_x1')).toEqual({
        kind: 'album',
        id: 'MPREb_x1',
      });
    });

    it('returns every kind, labelled, when a kind is asked for', async () => {
      answer(MIXED());
      const r = (await runOp(env, 'media.search', { query: 'coldplay', kind: 'all' })) as {
        results: Array<{ id: string; kind: string; title: string; durationSeconds: number | null }>;
      };
      expect(r.results.map((x) => [x.kind, x.id])).toEqual([
        ['song', 'aaaaaaaaaaa'],
        ['video', 'vvvvvvvvvvv'],
        ['album', 'MPREb_album01'],
        ['artist', 'UCartist0001'],
        ['playlist', 'PLmix0001'],
        ['playlist', 'VLPLother01'],
      ]);
      // The song's artist link doesn't turn the song row into an artist.
      expect(r.results[0]).toMatchObject({ title: 'Yellow', durationSeconds: 180 });
      expect(r.results[2]).toMatchObject({ title: 'Parachutes', durationSeconds: null });
    });

    it('keeps the old songs-only answer when no kind is given', async () => {
      answer(MIXED());
      const r = (await runOp(env, 'media.search', { query: 'coldplay' })) as {
        results: Array<Record<string, unknown>>;
      };
      expect(r.results.map((x) => x.id)).toEqual(['aaaaaaaaaaa', 'vvvvvvvvvvv']);
      expect(r.results.every((x) => !('kind' in x))).toBe(true);
    });

    it('uses the filter chip for one kind', async () => {
      const albums = Array.from({ length: 25 }, (_, i) =>
        collectionRow(`browse/MPREb_a${String(i).padStart(3, '0')}`, `Album ${i}`, 'Album • X'),
      ).join('');
      answer(MIXED(), { Albums: albums });
      const r = (await runOp(env, 'media.search', { query: 'coldplay', kind: 'albums' })) as {
        results: Array<{ kind: string }>;
      };
      expect(r.results).toHaveLength(25);
      expect(r.results.every((x) => x.kind === 'album')).toBe(true);
    });

    it('filters the mixed results when there is no chip', async () => {
      answer(MIXED());
      const r = (await runOp(env, 'media.search', { query: 'coldplay', kind: 'playlists' })) as {
        results: Array<{ id: string }>;
      };
      expect(r.results.map((x) => x.id)).toEqual(['PLmix0001', 'VLPLother01']);
    });

    it('caps mixed results at 30 and rejects unknown kinds', async () => {
      $('ytmusic-search-page')!.innerHTML = Array.from({ length: 40 }, (_, i) =>
        collectionRow(`browse/MPREb_${String(i).padStart(4, '0')}`, `A${i}`, 'Album'),
      ).join('');
      expect(scrapeResults(env, 30, 'all')).toHaveLength(30);
      await expect(
        runOp(env, 'media.search', { query: 'x', kind: 'podcasts' }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    });

    it('opens an album on screen and presses its Play button', async () => {
      $('ytmusic-search-page')!.innerHTML = MIXED();
      const link = deepQueryAll(document, 'a').find((a) =>
        a.getAttribute('href')?.includes('MPREb_album01'),
      )!;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        setUrl('/browse/MPREb_album01');
        $('ytmusic-search-page')!.innerHTML = collectionHeader();
        $('[aria-label="Play all"]')!.addEventListener('click', () => {
          paused = false;
        });
      });
      await expect(
        runOp(env, 'media.playCollection', { kind: 'album', id: 'MPREb_album01' }),
      ).resolves.toEqual({ status: 'started' });
      expect(paused).toBe(false);
    });

    it('shuffles an artist', async () => {
      $('ytmusic-search-page')!.innerHTML = MIXED();
      // The artist's own row (song rows link to the artist too).
      const link = deepQueryAll(document, 'a')
        .filter((a) => a.getAttribute('href') === 'channel/UCartist0001')
        .at(-1)!;
      let shuffled = false;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        setUrl('/channel/UCartist0001');
        $('ytmusic-search-page')!.innerHTML = collectionHeader(true);
        $('[aria-label="Shuffle"]')!.addEventListener('click', () => {
          shuffled = true;
          paused = false;
        });
      });
      await expect(
        runOp(env, 'media.playCollection', { kind: 'artist', id: 'UCartist0001' }),
      ).resolves.toEqual({ status: 'started' });
      expect(shuffled).toBe(true);
    });

    it('says when the page has no Play button', async () => {
      $('ytmusic-search-page')!.innerHTML = MIXED();
      const link = deepQueryAll(document, 'a').find((a) =>
        a.getAttribute('href')?.includes('PLmix0001'),
      )!;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        setUrl('/playlist?list=PLmix0001');
      });
      await expect(
        runOp(env, 'media.playCollection', { kind: 'playlist', id: 'PLmix0001' }),
      ).rejects.toMatchObject({ code: 'PAGE_INCOMPATIBLE' });
    });

    it('opens the page when the result is no longer on screen', async () => {
      vi.useFakeTimers();
      const assign = vi.fn();
      const win = { location: { href: 'https://music.youtube.com/', assign } };
      const e2 = { ...env, win: win as unknown as Window };
      try {
        await expect(
          runOp(e2, 'media.playCollection', { kind: 'playlist', id: 'PLmix0001' }),
        ).resolves.toEqual({ status: 'navigating' });
        vi.advanceTimersByTime(100);
        expect(assign).toHaveBeenCalledWith('https://music.youtube.com/playlist?list=PLmix0001');
        await runOp(e2, 'media.playCollection', { kind: 'album', id: 'MPREb_x' });
        await runOp(e2, 'media.playCollection', { kind: 'artist', id: 'UCx' });
        await runOp(e2, 'media.playCollection', { kind: 'playlist', id: 'VLPLx' });
        vi.advanceTimersByTime(100);
        expect(assign.mock.calls.slice(1).map((c) => c[0])).toEqual([
          'https://music.youtube.com/browse/MPREb_x',
          'https://music.youtube.com/channel/UCx',
          'https://music.youtube.com/browse/VLPLx',
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('validates collection params', async () => {
      await expect(
        runOp(env, 'media.playCollection', { kind: 'song', id: 'MPREb_x' }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      await expect(
        runOp(env, 'media.playCollection', { kind: 'album', id: '../x' }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    });
  });

  describe('play next / add to queue', () => {
    function songWithMenu(items: string[], onPick?: (label: string) => void) {
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      const row = deepQueryAll(document, 'a').find((a) =>
        a.getAttribute('href')?.includes('ccccccccccc'),
      )!.parentElement!;
      (row.closest('ytmusic-responsive-list-item-renderer') ?? row).insertAdjacentHTML(
        'beforeend',
        rowMenu(),
      );
      $('[aria-label="Action menu"]')!.addEventListener('click', () => {
        document.body.insertAdjacentHTML('beforeend', menuPopup(items));
        for (const it of Array.from(document.querySelectorAll('tp-yt-paper-item'))) {
          it.addEventListener('click', () => {
            onPick?.(it.textContent ?? '');
            document.querySelector('ytmusic-menu-popup-renderer')?.remove();
          });
        }
      });
    }
    const queueLen = () => $$('ytmusic-player-queue-item').length;
    function addToQueue() {
      $('ytmusic-player-queue')!.insertAdjacentHTML(
        'beforeend',
        '<ytmusic-player-queue-item><div class="song-info"><span class="song-title">Third</span></div></ytmusic-player-queue-item>',
      );
    }

    it('clicks Play next and confirms from the queue', async () => {
      const picked: string[] = [];
      songWithMenu(['Start radio', 'Play next', 'Add to queue'], (l) => {
        picked.push(l);
        addToQueue();
      });
      const before = queueLen();
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ccccccccccc', position: 'next' }),
      ).resolves.toEqual({ confirmed: true });
      expect(picked).toEqual(['Play next']);
      expect(queueLen()).toBe(before + 1);
    });

    it('reports unconfirmed when the queue does not change', async () => {
      const picked: string[] = [];
      songWithMenu(['Play next', 'Add to queue'], (l) => picked.push(l));
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ccccccccccc', position: 'end' }),
      ).resolves.toEqual({ confirmed: false });
      expect(picked).toEqual(['Add to queue']);
    });

    it('refuses menus in another language', async () => {
      songWithMenu(['Lire ensuite', 'Ajouter à la file d’attente']);
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ccccccccccc', position: 'next' }),
      ).rejects.toMatchObject({ code: 'LANGUAGE_UNSUPPORTED' });
    });

    it('needs the song on screen and its menu', async () => {
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ddddddddddd', position: 'next' }),
      ).rejects.toMatchObject({ code: 'TRACK_NOT_FOUND' });
      $('ytmusic-search-page')!.innerHTML = resultRow('ccccccccccc', 'Third', 'Artist Z');
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ccccccccccc', position: 'next' }),
      ).rejects.toMatchObject({ code: 'PAGE_INCOMPATIBLE' });
      await expect(
        runOp(env, 'media.queueAdd', { trackId: 'ccccccccccc', position: 'top' }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    });
  });
});
