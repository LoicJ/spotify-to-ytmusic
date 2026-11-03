// Deezer link parsing and metadata, from Deezer's public API (no key needed).

const API = 'https://api.deezer.com';
const WEB_URL = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist|artist|episode|show)\/(\d+)/i;
const SHORT_LINK = /^https?:\/\/(?:link\.deezer\.com|deezer\.page\.link|dzr\.page\.link)\/\S+/i;
// Playlists can be long; the page and the save stop at this many songs.
export const MAX_PLAYLIST_TRACKS = 500;

/**
 * Parses a Deezer link. Returns { type, id } for a direct link, { type: 'short', url }
 * for a share link that must be resolved over the network, or null.
 */
export function parseDeezerLink(input) {
  const text = String(input ?? '').trim();
  const match = text.match(WEB_URL);
  if (match) return { type: match[1].toLowerCase(), id: match[2] };
  if (SHORT_LINK.test(text)) return { type: 'short', url: text };
  return null;
}

export function deezerUrl(type, id) {
  return `https://www.deezer.com/${type}/${id}`;
}

/** Follows a link.deezer.com / deezer.page.link share link to the real Deezer link. */
export async function resolveDeezerShortLink(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, { redirect: 'follow', credentials: 'omit' });
  const direct = parseDeezerLink(response.url);
  if (direct && direct.type !== 'short') return direct;
  // Some share links land on a page that carries the target link.
  const html = await response.text();
  const found = html.match(/https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:track|album|playlist|artist|episode|show)\/\d+/i);
  return found ? parseDeezerLink(found[0]) : null;
}

async function api(path, fetchImpl) {
  const response = await fetchImpl(`${API}/${path}`, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Deezer API HTTP ${response.status} for ${path}`);
  const data = await response.json();
  // Deezer answers errors with HTTP 200 and an "error" object.
  if (data?.error) throw new Error(`Deezer API error for ${path}: ${data.error.message ?? data.error.type}`);
  return data;
}

function mainArtists(entity) {
  const names = (entity.contributors ?? [])
    .filter((contributor) => !contributor.role || contributor.role === 'Main')
    .map((contributor) => contributor.name)
    .filter(Boolean);
  if (names.length > 0) return [...new Set(names)];
  return entity.artist?.name ? [entity.artist.name] : [];
}

function duration(seconds) {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Turns a Deezer API track into { title, artists, album, durationSeconds }. */
export function parseDeezerTrack(data) {
  if (!data?.title) return null;
  return {
    title: data.title,
    artists: mainArtists(data),
    album: data.album?.title ?? null,
    durationSeconds: duration(data.duration),
  };
}

/** Turns a Deezer API album into { title, artists, year }. */
export function parseDeezerAlbum(data) {
  if (!data?.title) return null;
  const year = Number(String(data.release_date ?? '').slice(0, 4));
  return {
    title: data.title,
    artists: mainArtists(data),
    year: Number.isInteger(year) && year > 1900 ? year : null,
  };
}

const PARSERS = { track: parseDeezerTrack, album: parseDeezerAlbum };

/** Reads a Deezer track's or album's metadata. */
export async function fetchDeezerMetadata(type, id, fetchImpl = fetch) {
  const parse = PARSERS[type];
  if (!parse) throw new Error(`No metadata source for Deezer ${type}`);
  const metadata = parse(await api(`${type}/${id}`, fetchImpl));
  if (!metadata) throw new Error(`No ${type} metadata in the Deezer answer for ${id}`);
  return metadata;
}

/** Turns a track of a Deezer playlist into the shape the playlist page uses. */
export function parseDeezerPlaylistTrack(entry) {
  if (!entry?.id || !entry.title || (entry.type && entry.type !== 'track')) return null;
  return {
    source: 'deezer',
    id: String(entry.id),
    title: entry.title,
    artists: entry.artist?.name ? [entry.artist.name] : [],
    durationSeconds: duration(entry.duration),
  };
}

/** Reads a public playlist: { title, tracks, totalTracks }, up to MAX_PLAYLIST_TRACKS songs. */
export async function fetchDeezerPlaylist(id, fetchImpl = fetch) {
  const playlist = await api(`playlist/${id}?limit=1`, fetchImpl);
  if (!playlist?.title) throw new Error(`No playlist data for Deezer playlist ${id}`);
  const tracks = [];
  let total = Number(playlist.nb_tracks) || 0;
  for (let index = 0; tracks.length < MAX_PLAYLIST_TRACKS; ) {
    const page = await api(`playlist/${id}/tracks?limit=100&index=${index}`, fetchImpl);
    const entries = page.data ?? [];
    for (const entry of entries) {
      const track = parseDeezerPlaylistTrack(entry);
      if (track && tracks.length < MAX_PLAYLIST_TRACKS) tracks.push(track);
    }
    total = Math.max(total, Number(page.total) || 0);
    if (!page.next || entries.length === 0) break;
    index += entries.length;
  }
  return { title: playlist.title, tracks, totalTracks: Math.max(total, tracks.length) };
}
