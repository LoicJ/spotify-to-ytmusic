import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchTrackMetadata, parseEmbedMetadata, parseSpotifyLink, parseTrackMetadata, resolveShortLink } from '../src/lib/spotify.js';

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
