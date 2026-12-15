import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMusicLink, prepareLink, prepareTrack, UnsupportedLinkError } from '../src/lib/resolve.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

async function fakeFetch(url) {
  if (url.startsWith('https://open.spotify.com/track/')) {
    return { ok: true, status: 200, text: async () => fixture('spotify-track-meta.html') };
  }
  if (url.startsWith('https://open.spotify.com/album/')) {
    return { ok: true, status: 200, text: async () => fixture('spotify-album-meta.html') };
  }
  if (url === 'https://api.deezer.com/track/3135556') {
    return { ok: true, status: 200, json: async () => JSON.parse(fixture('deezer-track.json')) };
  }
  if (url === 'https://api.deezer.com/album/302127') {
    return { ok: true, status: 200, json: async () => JSON.parse(fixture('deezer-album.json')) };
  }
  if (url.startsWith('https://link.deezer.com/')) {
    return { url: 'https://www.deezer.com/fr/track/3135556', text: async () => '' };
  }
  if (url.startsWith('https://spotify.link/')) {
    return { url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=1', text: async () => '' };
  }
  throw new Error(`Unexpected fetch: ${url}`);
}

test('prepares the YouTube Music search for a Spotify track', async () => {
  const result = await prepareLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', { fetchImpl: fakeFetch });
  assert.equal(result.type, 'track');
  assert.equal(result.source, 'spotify');
  assert.equal(result.id, '4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(result.item.title, 'Never Gonna Give You Up');
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Rick%20Astley%20Never%20Gonna%20Give%20You%20Up');
});

test('prepares the YouTube Music search for a Spotify album', async () => {
  const result = await prepareLink('https://open.spotify.com/intl-fr/album/4m2880jivSbbyEGAKfITCa?si=x', { fetchImpl: fakeFetch });
  assert.equal(result.type, 'album');
  assert.deepEqual(result.item, { title: 'Random Access Memories', artists: ['Daft Punk'], year: 2013 });
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Daft%20Punk%20Random%20Access%20Memories');
});

test('follows short links', async () => {
  const result = await prepareLink('https://spotify.link/abc', { fetchImpl: fakeFetch });
  assert.equal(result.source, 'spotify');
  assert.equal(result.id, '4cOdK2wGLETKBW3PvgPWqT');
});

test('passes playlists on to the playlist page without fetching them', async () => {
  const result = await prepareLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1', { fetchImpl: fakeFetch });
  assert.deepEqual(result, { source: 'spotify', type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' });
});

test('rejects artists and podcasts', async () => {
  for (const link of ['https://open.spotify.com/artist/0gxyHStUsqpMadRV0Di1Qt', 'https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk']) {
    await assert.rejects(prepareLink(link, { fetchImpl: fakeFetch }), UnsupportedLinkError, link);
  }
});

test('prepares a track read from a playlist', () => {
  const result = prepareTrack({ source: 'spotify', id: '2WfaOiMkCvy7F5fcp2zZ8L', title: 'Take on Me', artists: ['a-ha'], durationSeconds: 225 });
  assert.equal(result.type, 'track');
  assert.equal(result.source, 'spotify');
  assert.equal(result.id, '2WfaOiMkCvy7F5fcp2zZ8L');
  assert.deepEqual(result.item, { title: 'Take on Me', artists: ['a-ha'], durationSeconds: 225 });
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=a-ha%20Take%20on%20Me');
});

test('rejects links that are neither Spotify nor Deezer', async () => {
  await assert.rejects(prepareLink('https://example.com', { fetchImpl: fakeFetch }), UnsupportedLinkError);
});

test('tells Spotify and Deezer links apart', () => {
  assert.deepEqual(parseMusicLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), {
    source: 'spotify',
    type: 'track',
    id: '4cOdK2wGLETKBW3PvgPWqT',
  });
  assert.deepEqual(parseMusicLink('https://www.deezer.com/fr/track/3135556'), { source: 'deezer', type: 'track', id: '3135556' });
  assert.equal(parseMusicLink('https://example.com/track/1'), null);
});

test('prepares the YouTube Music search for a Deezer track', async () => {
  const result = await prepareLink('https://www.deezer.com/fr/track/3135556', { fetchImpl: fakeFetch });
  assert.equal(result.source, 'deezer');
  assert.equal(result.id, '3135556');
  assert.deepEqual(result.item, { title: 'Harder, Better, Faster, Stronger', artists: ['Daft Punk'], album: 'Discovery', durationSeconds: 226 });
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Daft%20Punk%20Harder%2C%20Better%2C%20Faster%2C%20Stronger');
});

test('prepares the YouTube Music search for a Deezer album', async () => {
  const result = await prepareLink('https://www.deezer.com/album/302127', { fetchImpl: fakeFetch });
  assert.deepEqual(result.item, { title: 'Discovery', artists: ['Daft Punk'], year: 2001 });
});

test('follows Deezer share links', async () => {
  const result = await prepareLink('https://link.deezer.com/s/abc', { fetchImpl: fakeFetch });
  assert.equal(result.source, 'deezer');
  assert.equal(result.id, '3135556');
});

test('passes Deezer playlists on to the playlist page', async () => {
  const result = await prepareLink('https://www.deezer.com/fr/playlist/908622995', { fetchImpl: fakeFetch });
  assert.deepEqual(result, { source: 'deezer', type: 'playlist', id: '908622995' });
});

test('rejects Deezer artists', async () => {
  await assert.rejects(prepareLink('https://www.deezer.com/fr/artist/27', { fetchImpl: fakeFetch }), UnsupportedLinkError);
});

test('tells Apple Music links apart and prepares their search', async () => {
  assert.deepEqual(parseMusicLink('https://music.apple.com/fr/album/discovery/697194953?i=697195787'), {
    source: 'apple',
    type: 'track',
    id: 'fr:697195787',
  });
  const fetchImpl = async (url) => {
    assert.equal(url, 'https://itunes.apple.com/lookup?id=697195787&country=fr');
    return { ok: true, status: 200, json: async () => JSON.parse(fixture('apple-lookup-track.json')) };
  };
  const result = await prepareLink('https://music.apple.com/fr/song/harder-better-faster-stronger/697195787', { fetchImpl });
  assert.equal(result.source, 'apple');
  assert.equal(result.searchUrl, 'https://music.youtube.com/search?q=Daft%20Punk%20Harder%20Better%20Faster%20Stronger');
});

test('passes Apple Music playlists on to the playlist page', async () => {
  const result = await prepareLink('https://music.apple.com/fr/playlist/tubes-du-moment/pl.f4d106fed2bd41149aaacabb233eb5eb', { fetchImpl: fakeFetch });
  assert.deepEqual(result, { source: 'apple', type: 'playlist', id: 'fr:pl.f4d106fed2bd41149aaacabb233eb5eb' });
});
