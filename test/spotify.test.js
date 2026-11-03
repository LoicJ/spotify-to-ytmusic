import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fetchPlaylist,
  fetchSpotifyMetadata,
  fetchTrackMetadata,
  parseAlbumMetadata,
  parseEmbedAlbumMetadata,
  parseEmbedMetadata,
  parseEmbedPlaylist,
  parsePlaylistSongCount,
  parseSpotifyLink,
  parseTrackMetadata,
  resolveShortLink,
} from '../src/lib/spotify.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const ID = '4cOdK2wGLETKBW3PvgPWqT';

test('parses track web links, with or without locale and query string', () => {
  for (const link of [
    `https://open.spotify.com/track/${ID}`,
    `https://open.spotify.com/track/${ID}?si=abc123`,
    `https://open.spotify.com/intl-fr/track/${ID}`,
    `https://open.spotify.com/intl-pt-br/track/${ID}?si=x`,
    `https://open.spotify.com/embed/track/${ID}`,
    `  https://open.spotify.com/track/${ID}  `,
  ]) {
    assert.deepEqual(parseSpotifyLink(link), { type: 'track', id: ID }, link);
  }
});

test('parses Spotify URIs', () => {
  assert.deepEqual(parseSpotifyLink(`spotify:track:${ID}`), { type: 'track', id: ID });
});

test('reports other Spotify link types', () => {
  assert.deepEqual(parseSpotifyLink(`https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M`), {
    type: 'playlist',
    id: '37i9dQZF1DXcBWIGoYBM5M',
  });
});

test('recognizes short links', () => {
  assert.deepEqual(parseSpotifyLink('https://spotify.link/ZN5Ywb0aJDb'), {
    type: 'short',
    url: 'https://spotify.link/ZN5Ywb0aJDb',
  });
});

test('rejects non-Spotify input', () => {
  for (const input of ['', null, 'https://example.com/track/abc', `https://open.spotify.com/track/short`]) {
    assert.equal(parseSpotifyLink(input), null, String(input));
  }
});

test('resolves a short link from the redirect target', async () => {
  const fakeFetch = async () => ({ url: `https://open.spotify.com/track/${ID}?si=1`, text: async () => '' });
  assert.deepEqual(await resolveShortLink('https://spotify.link/x', fakeFetch), { type: 'track', id: ID });
});

test('resolves a short link from the landing page content', async () => {
  const fakeFetch = async () => ({
    url: 'https://spotify.app.link/x',
    text: async () => `<a href="https://open.spotify.com/track/${ID}?si=1">open</a>`,
  });
  assert.deepEqual(await resolveShortLink('https://spotify.link/x', fakeFetch), { type: 'track', id: ID });
});

test('reads track metadata from a Spotify page', () => {
  assert.deepEqual(parseTrackMetadata(fixture('spotify-track-meta.html')), {
    title: 'Never Gonna Give You Up',
    artists: ['Rick Astley'],
    album: 'Whenever You Need Somebody',
    durationSeconds: 214,
  });
});

test('reads every artist of a multi-artist track', () => {
  const metadata = parseTrackMetadata(fixture('spotify-track-multi-artist-meta.html'));
  assert.equal(metadata.title, 'Old Town Road (feat. Billy Ray Cyrus) - Remix');
  assert.deepEqual(metadata.artists, ['Lil Nas X', 'Billy Ray Cyrus']);
  assert.equal(metadata.durationSeconds, 157);
});

test('decodes HTML entities in metadata', () => {
  const html =
    '<meta property="og:title" content="Don&#x27;t Stop Me Now &amp; More"/>' +
    '<meta property="og:description" content="Queen · Jazz · Song · 1978"/>';
  const metadata = parseTrackMetadata(html);
  assert.equal(metadata.title, "Don't Stop Me Now & More");
  assert.deepEqual(metadata.artists, ['Queen']);
  assert.equal(metadata.durationSeconds, null);
});

test('returns null when the page has no track metadata', () => {
  assert.equal(parseTrackMetadata('<html></html>'), null);
});

const embedHtml = `<html><script id="__NEXT_DATA__" type="application/json">${fixture('spotify-embed-multi-artist.json')}</script></html>`;

test('reads track metadata from the Spotify embed page', () => {
  assert.deepEqual(parseEmbedMetadata(embedHtml), {
    title: 'Old Town Road (feat. Billy Ray Cyrus) - Remix',
    artists: ['Lil Nas X', 'Billy Ray Cyrus'],
    album: null,
    durationSeconds: 157,
  });
  assert.equal(parseEmbedMetadata('<html></html>'), null);
  assert.equal(parseEmbedMetadata('<script id="__NEXT_DATA__" type="application/json">{oops</script>'), null);
});

test('fetches without cookies and falls back to the embed page', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, credentials: options?.credentials });
    // Signed-in style answer: a page without the metadata tags.
    if (url.includes('/embed/')) return { ok: true, text: async () => embedHtml };
    return { ok: true, text: async () => '<html><body>app shell</body></html>' };
  };
  const metadata = await fetchTrackMetadata('2YpeDb67231RjR0MgVLzsG', fakeFetch);
  assert.equal(metadata.title, 'Old Town Road (feat. Billy Ray Cyrus) - Remix');
  assert.deepEqual(calls.map((c) => c.credentials), ['omit', 'omit']);
  assert.ok(calls[1].url.endsWith('/embed/track/2YpeDb67231RjR0MgVLzsG'));
});

test('explains both failures when no source works', async () => {
  const fakeFetch = async () => ({ ok: false, status: 503, text: async () => '' });
  await assert.rejects(fetchTrackMetadata('2YpeDb67231RjR0MgVLzsG', fakeFetch), /HTTP 503.*HTTP 503/);
});

test('reads album metadata from a Spotify album page', () => {
  assert.deepEqual(parseAlbumMetadata(fixture('spotify-album-meta.html')), {
    title: 'Random Access Memories',
    artists: ['Daft Punk'],
    year: 2013,
  });
});

test('keeps " - " inside album titles', () => {
  const html =
    '<meta property="og:title" content="Listen to Hits - Vol. 2 - Album by Some Band | Spotify"/>' +
    '<meta property="og:description" content="Some Band, Guest · album · 1999 · 12 songs"/>';
  assert.deepEqual(parseAlbumMetadata(html), { title: 'Hits - Vol. 2', artists: ['Some Band', 'Guest'], year: 1999 });
});

test('reads album metadata from the embed page, artists from the subtitle', () => {
  const data = { props: { pageProps: { state: { data: { entity: { type: 'album', name: 'Random Access Memories', subtitle: 'Daft Punk' } } } } } };
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
  assert.deepEqual(parseEmbedAlbumMetadata(html), { title: 'Random Access Memories', artists: ['Daft Punk'], year: null });
});

test('fetches album metadata from the album page', async () => {
  const urls = [];
  const fakeFetch = async (url) => {
    urls.push(url);
    return { ok: true, text: async () => fixture('spotify-album-meta.html') };
  };
  const album = await fetchSpotifyMetadata('album', '4m2880jivSbbyEGAKfITCa', fakeFetch);
  assert.equal(album.title, 'Random Access Memories');
  assert.deepEqual(urls, ['https://open.spotify.com/album/4m2880jivSbbyEGAKfITCa']);
});

const playlistEmbedHtml = `<script id="__NEXT_DATA__" type="application/json">${fixture('spotify-embed-playlist.json')}</script>`;

test('reads a playlist name and songs from the embed page', () => {
  const playlist = parseEmbedPlaylist(playlistEmbedHtml);
  assert.equal(playlist.title, 'All Out 80s');
  assert.equal(playlist.tracks.length, 3);
  assert.deepEqual(playlist.tracks[1], {
    source: 'spotify',
    id: '2WfaOiMkCvy7F5fcp2zZ8L',
    title: 'Take on Me',
    artists: ['a-ha'],
    durationSeconds: 225,
  });
});

test('skips podcast episodes in playlists', () => {
  const data = { props: { pageProps: { state: { data: { entity: { name: 'Mix', trackList: [
    { uri: 'spotify:episode:4rOoJ6Egrf8K2IrywzwOMk', title: 'Episode', subtitle: 'Show' },
    { uri: 'spotify:track:2WfaOiMkCvy7F5fcp2zZ8L', title: 'Take on Me', subtitle: 'a-ha', duration: 225280 },
  ] } } } } } };
  const playlist = parseEmbedPlaylist(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`);
  assert.deepEqual(playlist.tracks.map((track) => track.title), ['Take on Me']);
});

test('reads the total song count of a playlist page', () => {
  assert.equal(parsePlaylistSongCount('<meta name="music:song_count" content="150"/>'), 150);
  assert.equal(parsePlaylistSongCount('<html></html>'), null);
});

test('fetches a playlist with its real total, even when the embed page is cut', async () => {
  const fakeFetch = async (url) => ({
    ok: true,
    text: async () => (url.includes('/embed/') ? playlistEmbedHtml : '<meta name="music:song_count" content="150"/>'),
  });
  const playlist = await fetchPlaylist('37i9dQZF1DX4UtSsGT1Sbe', fakeFetch);
  assert.equal(playlist.tracks.length, 3);
  assert.equal(playlist.totalTracks, 150);
});

test('still lists a playlist when its main page fails', async () => {
  const fakeFetch = async (url) =>
    url.includes('/embed/') ? { ok: true, text: async () => playlistEmbedHtml } : { ok: false, status: 500, text: async () => '' };
  const playlist = await fetchPlaylist('37i9dQZF1DX4UtSsGT1Sbe', fakeFetch);
  assert.equal(playlist.totalTracks, 3);
});
