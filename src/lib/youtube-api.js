// YouTube Data API v3: Google sign-in (OAuth, token flow) and playlist writes.
// The OAuth client ID is set by the user on the settings page; it is never in the code.

export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube';
const API = 'https://www.googleapis.com/youtube/v3';
const CLIENT_ID = /^[\w-]+\.apps\.googleusercontent\.com$/;

export class SetupNeededError extends Error {
  constructor() {
    super('No Google OAuth client ID set');
    this.name = 'SetupNeededError';
  }
}

export class YouTubeApiError extends Error {
  constructor(status, reason, message) {
    super(`YouTube API ${status} ${reason}: ${message}`);
    this.name = 'YouTubeApiError';
    this.status = status;
    this.reason = reason;
  }

  get isQuota() {
    return this.reason === 'quotaExceeded' || this.reason === 'rateLimitExceeded';
  }
}

export function isValidClientId(value) {
  return CLIENT_ID.test(String(value ?? '').trim());
}

/** Google sign-in URL. Without interactive, prompt=none fails fast instead of showing a page. */
export function authUrl({ clientId, redirectUri, interactive }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: YOUTUBE_SCOPE,
    include_granted_scopes: 'true',
  });
  if (!interactive) params.set('prompt', 'none');
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Reads the token from the sign-in redirect: { accessToken, expiresAt }. */
export function parseAuthRedirect(url, now = Date.now()) {
  const params = new URLSearchParams(new URL(url).hash.slice(1));
  const error = params.get('error') ?? new URL(url).searchParams.get('error');
  if (error) throw new Error(`Google sign-in failed: ${error}`);
  const accessToken = params.get('access_token');
  if (!accessToken) throw new Error('Google sign-in returned no token');
  const expiresIn = Number(params.get('expires_in')) || 3600;
  return { accessToken, expiresAt: now + expiresIn * 1000 };
}

async function call(token, path, { method = 'GET', body, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${API}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = data?.error?.errors?.[0]?.reason ?? data?.error?.status ?? 'unknown';
    throw new YouTubeApiError(response.status, reason, data?.error?.message ?? response.statusText);
  }
  return data;
}

/** Name of the signed-in YouTube channel (1 quota unit), to check the setup. */
export async function channelName(token, fetchImpl) {
  const data = await call(token, 'channels?part=snippet&mine=true', { fetchImpl });
  return data.items?.[0]?.snippet?.title ?? null;
}

/** Creates a private playlist and returns its ID (50 quota units). */
export async function createPlaylist(token, { title, description }, fetchImpl) {
  const data = await call(token, 'playlists?part=snippet,status', {
    method: 'POST',
    body: { snippet: { title, description }, status: { privacyStatus: 'private' } },
    fetchImpl,
  });
  return data.id;
}

/** Adds a video at the end of a playlist (50 quota units). */
export async function addToPlaylist(token, playlistId, videoId, fetchImpl) {
  await call(token, 'playlistItems?part=snippet', {
    method: 'POST',
    body: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } },
    fetchImpl,
  });
}

export function playlistUrl(playlistId) {
  return `https://music.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
}
