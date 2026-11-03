// Spotify link parsing and public track metadata (no API key needed).

const ID = '[A-Za-z0-9]{22}';
const WEB_URL = new RegExp(
  `^https?://open\\.spotify\\.com/(?:intl-[a-z]{2}(?:-[a-z]{2})?/)?(?:embed/)?(track|album|playlist|artist|episode|show)/(${ID})`,
  'i',
);
const URI = new RegExp(`^spotify:(track|album|playlist|artist|episode|show):(${ID})$`, 'i');
const SHORT_LINK = /^https?:\/\/(?:spotify\.link|spoti\.fi)\/\S+/i;

/**
 * Parses a Spotify link or URI.
 * Returns { type, id } for a direct link, { type: 'short', url } for a short
 * link that must be resolved over the network, or null if it is not Spotify.
 */
export function parseSpotifyLink(input) {
  const text = String(input ?? '').trim();
  const match = text.match(WEB_URL) ?? text.match(URI);
  if (match) return { type: match[1].toLowerCase(), id: match[2] };
  if (SHORT_LINK.test(text)) return { type: 'short', url: text };
  return null;
}

export function trackUrl(id) {
  return `https://open.spotify.com/track/${id}`;
}

/** Follows a spotify.link / spoti.fi short link to the real Spotify link. */
export async function resolveShortLink(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, { redirect: 'follow' });
  const direct = parseSpotifyLink(response.url);
  if (direct && direct.type !== 'short') return direct;
  // Some short links land on an HTML page that carries the target link.
  const html = await response.text();
  const found = html.match(new RegExp(`https://open\\.spotify\\.com/(?:intl-[a-z-]+/)?(?:track|album|playlist|artist|episode|show)/${ID}`, 'i'));
  return found ? parseSpotifyLink(found[0]) : null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function metaContent(html, key) {
  // Matches <meta property="key" content="..."> and <meta name="key" content="...">.
  const re = new RegExp(`<meta\\s+(?:property|name)="${key.replace(/[.:]/g, '\\$&')}"\\s+content="([^"]*)"`, 'i');
  const match = html.match(re);
  return match ? decodeEntities(match[1]) : null;
}

/** Extracts title, artists, album and duration from a Spotify track page. */
export function parseTrackMetadata(html) {
  const title = metaContent(html, 'og:title');
  if (!title) return null;
  const description = metaContent(html, 'og:description') ?? '';
  // og:description looks like "Artist A, Artist B · Album · Song · 1987".
  const parts = description.split(' · ');
  const artistsText = metaContent(html, 'music:musician_description') ?? parts[0] ?? '';
  const duration = Number(metaContent(html, 'music:duration'));
  return {
    title,
    artists: artistsText.split(', ').map((a) => a.trim()).filter(Boolean),
    album: parts.length >= 3 ? parts[1] : null,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
  };
}

/** Extracts title, artists and year from a Spotify album page. */
export function parseAlbumMetadata(html) {
  const rawTitle = metaContent(html, 'og:title');
  if (!rawTitle) return null;
  // og:title looks like "Listen to Random Access Memories - Album by Daft Punk | Spotify".
  const title = rawTitle.match(/^Listen to (.+) - (?:Album|Single|EP|Compilation) by .+ \| Spotify$/)?.[1] ?? rawTitle;
  // og:description looks like "Daft Punk · album · 2013 · 13 songs".
  const parts = (metaContent(html, 'og:description') ?? '').split(' · ');
  const year = Number((metaContent(html, 'music:release_date') ?? parts[2] ?? '').slice(0, 4));
  return {
    title,
    artists: (parts[0] ?? '').split(', ').map((a) => a.trim()).filter(Boolean),
    year: Number.isInteger(year) && year > 1900 ? year : null,
  };
}

function embedEntity(html) {
  const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!json) return null;
  try {
    return JSON.parse(json)?.props?.pageProps?.state?.data?.entity ?? null;
  } catch {
    return null;
  }
}

function embedArtists(entity) {
  const names = (entity.artists ?? []).map((artist) => artist?.name).filter(Boolean);
  // Album entities only carry a "subtitle" with the artist names.
  return names.length > 0 ? names : String(entity.subtitle ?? '').split(', ').map((a) => a.trim()).filter(Boolean);
}

/** Extracts track metadata from the Spotify embed player page (its __NEXT_DATA__ JSON). */
export function parseEmbedMetadata(html) {
  const entity = embedEntity(html);
  const title = entity?.name ?? entity?.title;
  if (!title) return null;
  const duration = Number(entity.duration);
  return {
    title,
    artists: embedArtists(entity),
    album: null,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration / 1000) : null,
  };
}

/** Extracts album metadata from the Spotify embed player page (no release year there). */
export function parseEmbedAlbumMetadata(html) {
  const entity = embedEntity(html);
  const title = entity?.name ?? entity?.title;
  if (!title) return null;
  return { title, artists: embedArtists(entity), year: null };
}

const SOURCES = {
  track: [
    { url: (id) => `https://open.spotify.com/track/${id}`, parse: parseTrackMetadata },
    { url: (id) => `https://open.spotify.com/embed/track/${id}`, parse: parseEmbedMetadata },
  ],
  album: [
    { url: (id) => `https://open.spotify.com/album/${id}`, parse: parseAlbumMetadata },
    { url: (id) => `https://open.spotify.com/embed/album/${id}`, parse: parseEmbedAlbumMetadata },
  ],
};

/**
 * Reads a track's or album's metadata. Tries the public page first, then the embed player page.
 * Requests go without cookies: when signed in to Spotify, the page can come back
 * without the metadata tags.
 */
export async function fetchSpotifyMetadata(type, id, fetchImpl = fetch) {
  const sources = SOURCES[type];
  if (!sources) throw new Error(`No metadata source for Spotify ${type}`);
  const failures = [];
  for (const source of sources) {
    const url = source.url(id);
    try {
      const response = await fetchImpl(url, { credentials: 'omit' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const metadata = source.parse(await response.text());
      if (metadata) return metadata;
      failures.push(`${url}: no ${type} metadata`);
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
    }
  }
  throw new Error(`Could not read the Spotify ${type}. ${failures.join('; ')}`);
}

export function fetchTrackMetadata(id, fetchImpl = fetch) {
  return fetchSpotifyMetadata('track', id, fetchImpl);
}

/** Extracts a playlist's name and tracks from the Spotify embed player page (100 tracks at most). */
export function parseEmbedPlaylist(html) {
  const entity = embedEntity(html);
  const title = entity?.name ?? entity?.title;
  if (!title || !Array.isArray(entity.trackList)) return null;
  const tracks = [];
  for (const entry of entity.trackList) {
    // Podcast episodes can sit in playlists too: only songs are kept.
    const id = String(entry?.uri ?? '').match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1];
    if (!id || !entry.title) continue;
    const duration = Number(entry.duration);
    tracks.push({
      source: 'spotify',
      id,
      title: entry.title,
      artists: String(entry.subtitle ?? '').split(', ').map((a) => a.trim()).filter(Boolean),
      durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration / 1000) : null,
    });
  }
  return { title, tracks };
}

/** Reads the total number of songs from a playlist page (music:song_count), or null. */
export function parsePlaylistSongCount(html) {
  const raw = metaContent(html, 'music:song_count');
  const count = raw === null ? NaN : Number(raw);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

/**
 * Reads a playlist: { title, tracks, totalTracks }. The embed page lists 100 tracks
 * at most; totalTracks (from the main page, when available) tells if some are missing.
 */
export async function fetchPlaylist(id, fetchImpl = fetch) {
  const get = async (url) => {
    const response = await fetchImpl(url, { credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.text();
  };
  const [embed, page] = await Promise.allSettled([
    get(`https://open.spotify.com/embed/playlist/${id}`),
    get(`https://open.spotify.com/playlist/${id}`),
  ]);
  if (embed.status === 'rejected') throw embed.reason;
  const playlist = parseEmbedPlaylist(embed.value);
  if (!playlist) throw new Error('No playlist data found on the Spotify embed page');
  const total = page.status === 'fulfilled' ? parsePlaylistSongCount(page.value) : null;
  return { ...playlist, totalTracks: Math.max(total ?? 0, playlist.tracks.length) };
}
