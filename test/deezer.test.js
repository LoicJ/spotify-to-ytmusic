import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fetchDeezerMetadata,
  fetchDeezerPlaylist,
  MAX_PLAYLIST_TRACKS,
  parseDeezerAlbum,
  parseDeezerLink,
  parseDeezerPlaylistTrack,
  parseDeezerTrack,
  resolveDeezerShortLink,
} from '../src/lib/deezer.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const json = (body) => ({ ok: true, status: 200, json: async () => body });

test('parses Deezer web links, with or without a language', () => {
  assert.deepEqual(parseDeezerLink('https://www.deezer.com/track/3135556'), { type: 'track', id: '3135556' });
  assert.deepEqual(parseDeezerLink('https://www.deezer.com/fr/album/302127?utm_source=deezer'), { type: 'album', id: '302127' });
  assert.deepEqual(parseDeezerLink('https://deezer.com/en-gb/playlist/908622995'), { type: 'playlist', id: '908622995' });
  assert.deepEqual(parseDeezerLink('  https://www.deezer.com/fr/artist/27  '), { type: 'artist', id: '27' });
});

test('recognizes Deezer share links', () => {
  for (const url of ['https://link.deezer.com/s/30XZ6eXvbMkHRnWVOinwY', 'https://deezer.page.link/abc123', 'https://dzr.page.link/xyz']) {
    assert.deepEqual(parseDeezerLink(url), { type: 'short', url });
  }
});

test('ignores links that are not Deezer', () => {
  assert.equal(parseDeezerLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), null);
  assert.equal(parseDeezerLink('https://www.deezer.com/fr/'), null);
  assert.equal(parseDeezerLink(''), null);
});

test('follows a share link to the Deezer link', async () => {
  const fetchImpl = async () => ({ url: 'https://www.deezer.com/fr/track/3135556?host=1', text: async () => '' });
  assert.deepEqual(await resolveDeezerShortLink('https://link.deezer.com/s/abc', fetchImpl), { type: 'track', id: '3135556' });
});

test('finds the Deezer link in the page of a share link', async () => {
  const fetchImpl = async () => ({
    url: 'https://deezer.page.link/abc',
    text: async () => '<a href="https://www.deezer.com/fr/playlist/908622995">Open</a>',
  });
  assert.deepEqual(await resolveDeezerShortLink('https://deezer.page.link/abc', fetchImpl), { type: 'playlist', id: '908622995' });
});

test('reads a track', () => {
  assert.deepEqual(parseDeezerTrack(fixture('deezer-track.json')), {
    title: 'Harder, Better, Faster, Stronger',
    artists: ['Daft Punk'],
    album: 'Discovery',
    durationSeconds: 226,
  });
});

test('keeps the main artists of a track, not the featured ones', () => {
  const track = parseDeezerTrack(fixture('deezer-track-featuring.json'));
  assert.equal(track.title, 'Titanium (feat. Sia)');
  assert.deepEqual(track.artists, ['David Guetta']);
});

test('reads an album with its year', () => {
  assert.deepEqual(parseDeezerAlbum(fixture('deezer-album.json')), { title: 'Discovery', artists: ['Daft Punk'], year: 2001 });
});

test('fetches metadata from the API without cookies', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init.credentials]);
    return json(fixture('deezer-track.json'));
  };
  const track = await fetchDeezerMetadata('track', '3135556', fetchImpl);
  assert.equal(track.title, 'Harder, Better, Faster, Stronger');
  assert.deepEqual(calls, [['https://api.deezer.com/track/3135556', 'omit']]);
});

test('reports Deezer API errors, which come with HTTP 200', async () => {
  const fetchImpl = async () => json({ error: { type: 'DataException', message: 'no data', code: 800 } });
  await assert.rejects(fetchDeezerMetadata('track', '1', fetchImpl), /no data/);
});

test('keeps only songs from a playlist', () => {
  const song = { id: 116348632, title: 'Hey Jude (Remastered 2015)', duration: 429, type: 'track', artist: { name: 'The Beatles' } };
  assert.deepEqual(parseDeezerPlaylistTrack(song), {
    source: 'deezer',
    id: '116348632',
    title: 'Hey Jude (Remastered 2015)',
    artists: ['The Beatles'],
    durationSeconds: 429,
  });
  assert.equal(parseDeezerPlaylistTrack({ ...song, type: 'episode' }), null);
});

function playlistApi(total) {
  const songs = Array.from({ length: total }, (_, i) => ({ id: i + 1, title: `Song ${i + 1}`, duration: 200, type: 'track', artist: { name: 'A' } }));
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/playlist/42') return json({ id: 42, title: 'Party', nb_tracks: total });
    const index = Number(searchParams.get('index'));
    const limit = Number(searchParams.get('limit'));
    const data = songs.slice(index, index + limit);
    const next = index + limit < total ? `https://api.deezer.com/playlist/42/tracks?limit=${limit}&index=${index + limit}` : undefined;
    return json({ data, total, next });
  };
  return { fetchImpl, calls };
}

test('reads every page of a playlist', async () => {
  const { fetchImpl, calls } = playlistApi(250);
  const playlist = await fetchDeezerPlaylist('42', fetchImpl);
  assert.equal(playlist.title, 'Party');
  assert.equal(playlist.tracks.length, 250);
  assert.equal(playlist.totalTracks, 250);
  assert.equal(playlist.tracks[249].title, 'Song 250');
  assert.equal(calls.length, 4);
});

test('stops long playlists at the limit and keeps the real total', async () => {
  const { fetchImpl } = playlistApi(MAX_PLAYLIST_TRACKS + 120);
  const playlist = await fetchDeezerPlaylist('42', fetchImpl);
  assert.equal(playlist.tracks.length, MAX_PLAYLIST_TRACKS);
  assert.equal(playlist.totalTracks, MAX_PLAYLIST_TRACKS + 120);
});
