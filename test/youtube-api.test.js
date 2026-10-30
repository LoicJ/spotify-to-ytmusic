import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addToPlaylist,
  authUrl,
  createPlaylist,
  isValidClientId,
  parseAuthRedirect,
  playlistUrl,
  YouTubeApiError,
} from '../src/lib/youtube-api.js';

const CLIENT_ID = '1234567890-abcdef.apps.googleusercontent.com';

function fakeFetch(status, body) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    return { ok: status < 400, status, statusText: 'x', json: async () => body };
  };
  return { impl, calls };
}

test('isValidClientId accepts Google client IDs only', () => {
  assert.equal(isValidClientId(CLIENT_ID), true);
  assert.equal(isValidClientId(`  ${CLIENT_ID} `), true);
  assert.equal(isValidClientId('AIzaSyD-some-api-key'), false);
  assert.equal(isValidClientId(''), false);
});

test('authUrl asks for a token with the YouTube scope', () => {
  const url = new URL(authUrl({ clientId: CLIENT_ID, redirectUri: 'https://abc.chromiumapp.org/', interactive: true }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(url.searchParams.get('redirect_uri'), 'https://abc.chromiumapp.org/');
  assert.equal(url.searchParams.get('response_type'), 'token');
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/youtube');
  assert.equal(url.searchParams.get('prompt'), null);
});

test('authUrl without interactive asks Google not to show a page', () => {
  const url = new URL(authUrl({ clientId: CLIENT_ID, redirectUri: 'https://abc.chromiumapp.org/', interactive: false }));
  assert.equal(url.searchParams.get('prompt'), 'none');
});

test('parseAuthRedirect reads the token and its expiry', () => {
  const token = parseAuthRedirect('https://abc.chromiumapp.org/#access_token=ya29.x&token_type=Bearer&expires_in=3599', 1000);
  assert.deepEqual(token, { accessToken: 'ya29.x', expiresAt: 1000 + 3599 * 1000 });
});

test('parseAuthRedirect throws on a sign-in error', () => {
  assert.throws(() => parseAuthRedirect('https://abc.chromiumapp.org/#error=login_required'), /login_required/);
  assert.throws(() => parseAuthRedirect('https://abc.chromiumapp.org/?error=access_denied'), /access_denied/);
  assert.throws(() => parseAuthRedirect('https://abc.chromiumapp.org/'), /no token/);
});

test('createPlaylist creates a private playlist and returns its ID', async () => {
  const { impl, calls } = fakeFetch(200, { id: 'PL123' });
  const id = await createPlaylist('tok', { title: 'All Out 80s', description: 'From Spotify' }, impl);
  assert.equal(id, 'PL123');
  assert.equal(calls[0].url, 'https://www.googleapis.com/youtube/v3/playlists?part=snippet,status');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(calls[0].body, {
    snippet: { title: 'All Out 80s', description: 'From Spotify' },
    status: { privacyStatus: 'private' },
  });
});

test('addToPlaylist adds the video to the playlist', async () => {
  const { impl, calls } = fakeFetch(200, {});
  await addToPlaylist('tok', 'PL123', 'lYBUbBu4W08', impl);
  assert.equal(calls[0].url, 'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet');
  assert.deepEqual(calls[0].body, {
    snippet: { playlistId: 'PL123', resourceId: { kind: 'youtube#video', videoId: 'lYBUbBu4W08' } },
  });
});

test('API errors carry the status and the reason, and flag the quota', async () => {
  const { impl } = fakeFetch(403, { error: { message: 'Quota', errors: [{ reason: 'quotaExceeded' }] } });
  const error = await addToPlaylist('tok', 'PL123', 'x', impl).catch((e) => e);
  assert.ok(error instanceof YouTubeApiError);
  assert.equal(error.status, 403);
  assert.equal(error.reason, 'quotaExceeded');
  assert.equal(error.isQuota, true);
});

test('playlistUrl points to YouTube Music', () => {
  assert.equal(playlistUrl('PL123'), 'https://music.youtube.com/playlist?list=PL123');
});
