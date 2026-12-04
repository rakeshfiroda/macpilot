import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OpError } from '../lib/types';
import {
  INCOMPATIBLE_AFTER_MS,
  clip,
  diagnose,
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
import { ctl as layout, mount, resultRow, type Mode } from './fixtures/ytm';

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
});
