import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  appleUrl,
  fetchAppleMetadata,
  fetchApplePlaylist,
  parseAppleAlbum,
  parseAppleLink,
  parseApplePlaylist,
  parseAppleTrack,
  resolveAppleShortLink,
} from '../src/lib/apple.js';

const text = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const lookup = (name) => JSON.parse(text(name)).results[0];

test('parses Apple Music song, album and playlist links with their storefront', () => {
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/song/harder-better-faster-stronger/697195787'), { type: 'track', id: 'fr:697195787' });
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/album/discovery/697194953'), { type: 'album', id: 'fr:697194953' });
  assert.deepEqual(parseAppleLink('https://music.apple.com/us/album/697194953'), { type: 'album', id: 'us:697194953' });
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/playlist/tubes-du-moment/pl.f4d106fed2bd41149aaacabb233eb5eb'), {
    type: 'playlist',
    id: 'fr:pl.f4d106fed2bd41149aaacabb233eb5eb',
  });
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/playlist/ma-playlist/pl.u-abcDEF123'), { type: 'playlist', id: 'fr:pl.u-abcDEF123' });
});

test('reads an album link with "?i=" as the song it points to', () => {
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/album/discovery/697194953?i=697195787&l=en'), { type: 'track', id: 'fr:697195787' });
});

test('accepts old iTunes links and links without a storefront', () => {
  assert.deepEqual(parseAppleLink('https://itunes.apple.com/fr/album/discovery/id697194953?i=697195787'), { type: 'track', id: 'fr:697195787' });
  assert.deepEqual(parseAppleLink('https://itunes.apple.com/fr/album/discovery/id697194953'), { type: 'album', id: 'fr:697194953' });
  assert.deepEqual(parseAppleLink('https://geo.music.apple.com/album/discovery/697194953'), { type: 'album', id: 'us:697194953' });
});

test('flags artists and short links, and ignores other links', () => {
  assert.deepEqual(parseAppleLink('https://music.apple.com/fr/artist/daft-punk/5468295'), { type: 'artist', id: 'fr:5468295' });
  assert.deepEqual(parseAppleLink('https://apple.co/3xYzAbc'), { type: 'short', url: 'https://apple.co/3xYzAbc' });
  assert.equal(parseAppleLink('https://music.apple.com/fr/browse'), null);
  assert.equal(parseAppleLink('https://www.apple.com/fr/music/'), null);
  assert.equal(parseAppleLink('not a link'), null);
});

test('builds Apple Music links back from IDs', () => {
  assert.equal(appleUrl('track', 'fr:697195787'), 'https://music.apple.com/fr/song/697195787');
  assert.equal(appleUrl('playlist', 'fr:pl.f4d1'), 'https://music.apple.com/fr/playlist/pl.f4d1');
});

test('follows apple.co short links', async () => {
  const fetchImpl = async () => ({ url: 'https://music.apple.com/fr/album/discovery/697194953?i=697195787', text: async () => '' });
  assert.deepEqual(await resolveAppleShortLink('https://apple.co/abc', fetchImpl), { type: 'track', id: 'fr:697195787' });
});

test('reads a song from the iTunes lookup', () => {
  assert.deepEqual(parseAppleTrack(lookup('apple-lookup-track.json')), {
    title: 'Harder Better Faster Stronger',
    artists: ['Daft Punk'],
    album: 'Discovery',
    durationSeconds: 225,
  });
});

test('reads an album from the iTunes lookup, without the Single or EP suffix', () => {
  assert.deepEqual(parseAppleAlbum(lookup('apple-lookup-album.json')), { title: 'Discovery', artists: ['Daft Punk'], year: 2001 });
  const single = { wrapperType: 'collection', collectionName: 'Nicole Kidman - Single', artistName: 'ADÉLA', releaseDate: '2026-10-10T07:00:00Z' };
  assert.deepEqual(parseAppleAlbum(single), { title: 'Nicole Kidman', artists: ['ADÉLA'], year: 2026 });
});

test('looks up metadata in the link storefront, without cookies', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init.credentials]);
    return { ok: true, status: 200, json: async () => JSON.parse(text('apple-lookup-track.json')) };
  };
  const track = await fetchAppleMetadata('track', 'fr:697195787', fetchImpl);
  assert.equal(track.title, 'Harder Better Faster Stronger');
  assert.deepEqual(calls, [['https://itunes.apple.com/lookup?id=697195787&country=fr', 'omit']]);
});

test('reports an empty lookup as an error', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ resultCount: 0, results: [] }) });
  await assert.rejects(fetchAppleMetadata('track', 'fr:1', fetchImpl), /No track found/);
});

test('reads a playlist name and songs from its page, without music videos', () => {
  const playlist = parseApplePlaylist(text('apple-playlist-page.html'), 'fr');
  assert.equal(playlist.title, 'Tubes du moment');
  assert.equal(playlist.tracks.length, 3);
  assert.equal(playlist.totalTracks, 52);
  assert.deepEqual(playlist.tracks[0], {
    source: 'apple',
    id: 'fr:6807192825',
    title: 'Nicole Kidman',
    artists: ['ADÉLA'],
    durationSeconds: 181,
  });
});

test('returns null for a page without playlist data', () => {
  assert.equal(parseApplePlaylist('<html><body>Not found</body></html>', 'fr'), null);
});

test('fetches the playlist page of the right storefront', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, text: async () => text('apple-playlist-page.html') };
  };
  const playlist = await fetchApplePlaylist('fr:pl.f4d106fed2bd41149aaacabb233eb5eb', fetchImpl);
  assert.equal(playlist.tracks.length, 3);
  assert.deepEqual(calls, ['https://music.apple.com/fr/playlist/pl.f4d106fed2bd41149aaacabb233eb5eb']);
});
