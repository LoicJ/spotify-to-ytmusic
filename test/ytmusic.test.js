import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  albumUrl,
  parseAlbumRow,
  parseAlbumRows,
  parseDuration,
  parseResultRow,
  parseResultRows,
  searchUrl,
  watchUrl,
} from '../src/lib/ytmusic.js';

const pageRows = JSON.parse(readFileSync(new URL('./fixtures/ytm-search-page-rows.json', import.meta.url), 'utf8'));

test('builds YouTube Music links', () => {
  assert.equal(searchUrl('Rick Astley Never'), 'https://music.youtube.com/search?q=Rick%20Astley%20Never');
  assert.equal(watchUrl('lYBUbBu4W08'), 'https://music.youtube.com/watch?v=lYBUbBu4W08');
});

test('parses durations', () => {
  assert.equal(parseDuration('3:34'), 214);
  assert.equal(parseDuration('1:02:03'), 3723);
  assert.equal(parseDuration('2B'), null);
});

test('reads a song row: artists, album and kind', () => {
  assert.deepEqual(parseResultRow(pageRows[0]), {
    videoId: 'lYBUbBu4W08',
    title: 'Never Gonna Give You Up',
    artists: ['Rick Astley'],
    album: 'Whenever You Need Somebody',
    durationSeconds: null,
    kind: 'song',
  });
});

test('reads a video row with its duration', () => {
  assert.deepEqual(parseResultRow(pageRows[3]), {
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artists: ['Rick Astley'],
    album: null,
    durationSeconds: 214,
    kind: 'video',
  });
});

test('uses the page result type when present', () => {
  const row = { title: 'Song', titleHref: 'watch?v=aaaaaaaaaaa', links: [], subtitle: '' };
  assert.equal(parseResultRow({ ...row, videoType: 'MUSIC_VIDEO_TYPE_ATV' }).kind, 'song');
  assert.equal(parseResultRow({ ...row, videoType: 'MUSIC_VIDEO_TYPE_OMV' }).kind, 'video');
  assert.equal(parseResultRow({ ...row, videoType: 'MUSIC_VIDEO_TYPE_UGC' }).kind, 'ugc');
  assert.equal(parseResultRow({ ...row, videoType: null }).kind, 'video');
});

test('skips rows without a video link or title', () => {
  assert.equal(parseResultRow({ title: 'Artist page', titleHref: 'channel/UC123', links: [], subtitle: '' }), null);
  assert.equal(parseResultRow({ title: '', titleHref: 'watch?v=lYBUbBu4W08', links: [], subtitle: '' }), null);
  assert.equal(parseResultRow(undefined), null);
});

test('drops duplicate rows and keeps the one with an album', () => {
  const rows = [
    { title: 'Song', titleHref: 'watch?v=aaaaaaaaaaa', links: [], subtitle: 'Song • X' },
    { title: 'Song', titleHref: 'watch?v=aaaaaaaaaaa', links: [{ href: 'browse/MPREb_1', text: 'Album' }], subtitle: '' },
  ];
  const parsed = parseResultRows(rows);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].album, 'Album');
  assert.equal(parseResultRows(pageRows).length, 7);
});

const albumRows = JSON.parse(readFileSync(new URL('./fixtures/ytm-search-page-album-ram.json', import.meta.url), 'utf8'));

test('reads album rows: browse id, artists and year', () => {
  assert.equal(albumUrl('MPREb_K8qWMWVqXGi'), 'https://music.youtube.com/browse/MPREb_K8qWMWVqXGi');
  assert.deepEqual(parseAlbumRow(albumRows[0]), {
    browseId: 'MPREb_K8qWMWVqXGi',
    title: 'Random Access Memories',
    artists: ['Daft Punk'],
    year: 2013,
  });
  // Artist and song rows are not albums.
  assert.equal(parseAlbumRow(albumRows[2]), null);
  assert.equal(parseAlbumRow(albumRows[3]), null);
});

test('drops duplicate album rows', () => {
  assert.deepEqual(parseAlbumRows(albumRows).map((a) => a.browseId), ['MPREb_K8qWMWVqXGi', 'MPREb_OgeEnoHTsCm']);
});
