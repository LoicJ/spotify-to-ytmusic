import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareSpotifyLink, prepareTrack, UnsupportedLinkError } from '../src/lib/resolve.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

async function fakeFetch(url) {
  if (url.startsWith('https://open.spotify.com/track/')) {
    return { ok: true, status: 200, text: async () => fixture('spotify-track-meta.html') };
  }
  if (url.startsWith('https://open.spotify.com/album/')) {
    return { ok: true, status: 200, text: async () => fixture('spotify-album-meta.html') };
  }
  if (url.startsWith('https://spotify.link/')) {
    return { url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=1', text: async () => '' };
  }
  throw new Error(`Unexpected fetch: ${url}`);
}

test('prepares the YouTube Music search for a Spotify track', async () => {
  const result = await prepareSpotifyLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', { fetchImpl: fakeFetch });
  assert.equal(result.type, 'track');
  assert.equal(result.spotifyId, '4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(result.item.title, 'Never Gonna Give You Up');
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Rick%20Astley%20Never%20Gonna%20Give%20You%20Up');
});

test('prepares the YouTube Music search for a Spotify album', async () => {
  const result = await prepareSpotifyLink('https://open.spotify.com/intl-fr/album/4m2880jivSbbyEGAKfITCa?si=x', { fetchImpl: fakeFetch });
  assert.equal(result.type, 'album');
  assert.deepEqual(result.item, { title: 'Random Access Memories', artists: ['Daft Punk'], year: 2013 });
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Daft%20Punk%20Random%20Access%20Memories');
});

test('follows short links', async () => {
  const result = await prepareSpotifyLink('https://spotify.link/abc', { fetchImpl: fakeFetch });
  assert.equal(result.spotifyId, '4cOdK2wGLETKBW3PvgPWqT');
});

test('passes playlists on to the playlist page without fetching them', async () => {
  const result = await prepareSpotifyLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1', { fetchImpl: fakeFetch });
  assert.deepEqual(result, { type: 'playlist', spotifyId: '37i9dQZF1DXcBWIGoYBM5M' });
});

test('rejects artists and podcasts', async () => {
  for (const link of ['https://open.spotify.com/artist/0gxyHStUsqpMadRV0Di1Qt', 'https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk']) {
    await assert.rejects(prepareSpotifyLink(link, { fetchImpl: fakeFetch }), UnsupportedLinkError, link);
  }
});

test('prepares a track read from a playlist', () => {
  const result = prepareTrack({ spotifyId: '2WfaOiMkCvy7F5fcp2zZ8L', title: 'Take on Me', artists: ['a-ha'], durationSeconds: 225 });
  assert.equal(result.type, 'track');
  assert.equal(result.spotifyId, '2WfaOiMkCvy7F5fcp2zZ8L');
  assert.deepEqual(result.item, { title: 'Take on Me', artists: ['a-ha'], durationSeconds: 225 });
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=a-ha%20Take%20on%20Me');
});

test('rejects links that are not Spotify', async () => {
  await assert.rejects(prepareSpotifyLink('https://example.com', { fetchImpl: fakeFetch }), UnsupportedLinkError);
});
