import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareSpotifyLink, UnsupportedLinkError } from '../src/lib/resolve.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

async function fakeFetch(url) {
  if (url.startsWith('https://open.spotify.com/track/')) {
    return { ok: true, status: 200, text: async () => fixture('spotify-track-meta.html') };
  }
  if (url.startsWith('https://spotify.link/')) {
    return { url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=1', text: async () => '' };
  }
  throw new Error(`Unexpected fetch: ${url}`);
}

test('prepares the YouTube Music search for a Spotify track', async () => {
  const result = await prepareSpotifyLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', { fetchImpl: fakeFetch });
  assert.equal(result.spotifyId, '4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(result.track.title, 'Never Gonna Give You Up');
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Rick%20Astley%20Never%20Gonna%20Give%20You%20Up');
});

test('follows short links', async () => {
  const result = await prepareSpotifyLink('https://spotify.link/abc', { fetchImpl: fakeFetch });
  assert.equal(result.spotifyId, '4cOdK2wGLETKBW3PvgPWqT');
});

test('rejects playlists for now', async () => {
  await assert.rejects(
    prepareSpotifyLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', { fetchImpl: fakeFetch }),
    (error) => error instanceof UnsupportedLinkError && error.type === 'playlist',
  );
});

test('rejects links that are not Spotify', async () => {
  await assert.rejects(prepareSpotifyLink('https://example.com', { fetchImpl: fakeFetch }), UnsupportedLinkError);
});
