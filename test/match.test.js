import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coreTitle, normalize, pickBestAlbum, pickBestMatch, searchQuery } from '../src/lib/match.js';
import { parseAlbumRows, parseResultRows } from '../src/lib/ytmusic.js';

// Rows read from real YouTube Music search pages.
const page = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const pageRows = page('ytm-search-page-rows.json');

test('picks the album version of Get Lucky, not the radio edit or a lyrics video', () => {
  const track = {
    title: 'Get Lucky (feat. Pharrell Williams and Nile Rodgers)',
    artists: ['Daft Punk', 'Pharrell Williams', 'Nile Rodgers'],
    durationSeconds: 370,
  };
  const best = pickBestMatch(track, parseResultRows(page('ytm-search-page-get-lucky.json')));
  assert.equal(best.candidate.videoId, '4D7u5KF7SP8');
});

test('picks the Old Town Road remix song, not the video or the other remixes', () => {
  const track = {
    title: 'Old Town Road (feat. Billy Ray Cyrus) - Remix',
    artists: ['Lil Nas X', 'Billy Ray Cyrus'],
    durationSeconds: 157,
  };
  const best = pickBestMatch(track, parseResultRows(page('ytm-search-page-old-town-road.json')));
  assert.equal(best.candidate.videoId, 'TxcmdhjmnEE');
});

const rick = {
  title: 'Never Gonna Give You Up',
  artists: ['Rick Astley'],
  album: 'Whenever You Need Somebody',
  durationSeconds: 214,
};

test('picks the official song, not the music video, from a real search page', () => {
  const best = pickBestMatch(rick, parseResultRows(pageRows));
  assert.equal(best.candidate.videoId, 'lYBUbBu4W08');
  assert.equal(best.candidate.kind, 'song');
});

test('normalizes accents, case and punctuation', () => {
  assert.equal(normalize('Beyoncé — Déjà Vu!'), 'beyonce deja vu');
  assert.equal(normalize('Simon & Garfunkel'), 'simon and garfunkel');
});

test('strips version suffixes from titles', () => {
  assert.equal(coreTitle('Old Town Road (feat. Billy Ray Cyrus) - Remix'), 'Old Town Road');
  assert.equal(coreTitle('Here Comes The Sun - Remastered 2019'), 'Here Comes The Sun');
});

test('builds the search query without featured artists but with the version', () => {
  assert.equal(
    searchQuery({ title: 'Old Town Road (feat. Billy Ray Cyrus) - Remix', artists: ['Lil Nas X', 'Billy Ray Cyrus'] }),
    'Lil Nas X Old Town Road - Remix',
  );
});

test('prefers the remix when the Spotify track is the remix', () => {
  const track = {
    title: 'Old Town Road (feat. Billy Ray Cyrus) - Remix',
    artists: ['Lil Nas X', 'Billy Ray Cyrus'],
    durationSeconds: 157,
  };
  const best = pickBestMatch(track, [
    { videoId: 'original', title: 'Old Town Road', artists: ['Lil Nas X'], durationSeconds: null, kind: 'song' },
    { videoId: 'remix', title: 'Old Town Road (Remix) (feat. Billy Ray Cyrus)', artists: ['Lil Nas X'], durationSeconds: null, kind: 'song' },
  ]);
  assert.equal(best.candidate.videoId, 'remix');
});

test('prefers the studio version over a live one', () => {
  const best = pickBestMatch(rick, [
    { videoId: 'live', title: 'Never Gonna Give You Up (Live)', artists: ['Rick Astley'], durationSeconds: null, kind: 'song' },
    { videoId: 'studio', title: 'Never Gonna Give You Up', artists: ['Rick Astley'], durationSeconds: null, kind: 'song' },
  ]);
  assert.equal(best.candidate.videoId, 'studio');
});

test('uses the duration when it is known', () => {
  const best = pickBestMatch(rick, [
    { videoId: 'extended', title: 'Never Gonna Give You Up', artists: ['Rick Astley'], durationSeconds: 400, kind: 'video' },
    { videoId: 'radio', title: 'Never Gonna Give You Up', artists: ['Rick Astley'], durationSeconds: 213, kind: 'video' },
  ]);
  assert.equal(best.candidate.videoId, 'radio');
});

test('returns null when nothing is close enough', () => {
  const best = pickBestMatch(rick, [
    { videoId: 'x', title: 'Never Give You Up', artists: ['Jerry Butler'], durationSeconds: null, kind: 'song' },
  ]);
  assert.equal(best, null);
});

const ram = { title: 'Random Access Memories', artists: ['Daft Punk'], year: 2013 };

test('picks the original album, not the Drumless Edition', () => {
  const best = pickBestAlbum(ram, parseAlbumRows(page('ytm-search-page-album-ram.json')));
  assert.equal(best.candidate.browseId, 'MPREb_K8qWMWVqXGi');
});

test('picks the right album without a release year', () => {
  const best = pickBestAlbum({ ...ram, year: null }, parseAlbumRows(page('ytm-search-page-album-ram.json')));
  assert.equal(best.candidate.browseId, 'MPREb_K8qWMWVqXGi');
});

test('prefers the deluxe edition when the Spotify album is the deluxe one', () => {
  const album = { title: 'Future Nostalgia (The Moonlight Edition)', artists: ['Dua Lipa'], year: 2021 };
  const best = pickBestAlbum(album, [
    { browseId: 'standard', title: 'Future Nostalgia', artists: ['Dua Lipa'], year: 2020 },
    { browseId: 'moonlight', title: 'Future Nostalgia (The Moonlight Edition)', artists: ['Dua Lipa'], year: 2021 },
  ]);
  assert.equal(best.candidate.browseId, 'moonlight');
});

test('returns no album when the artist does not match', () => {
  const best = pickBestAlbum(ram, [{ browseId: 'x', title: 'Memories', artists: ['Someone Else'], year: 2013 }]);
  assert.equal(best, null);
});
