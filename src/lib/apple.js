// Apple Music link parsing and metadata. Songs and albums come from Apple's public
// iTunes lookup API, playlists from the public playlist page. No key needed.
//
// Apple catalog IDs depend on the storefront (country), so IDs here carry it: "fr:697195787",
// "fr:pl.f4d106fed2bd41149aaacabb233eb5eb".

const HOSTS = new Set(['music.apple.com', 'geo.music.apple.com', 'itunes.apple.com']);
const SHORT_LINK = /^https?:\/\/apple\.co\/\S+/i;
const TYPES = { song: 'track', album: 'album', playlist: 'playlist', artist: 'artist' };

/**
 * Parses an Apple Music link. Returns { type, id } for a direct link, { type: 'short', url }
 * for an apple.co link, or null. An album link with "?i=" points to one of its songs.
 */
export function parseAppleLink(input) {
  const text = String(input ?? '').trim();
  if (SHORT_LINK.test(text)) return { type: 'short', url: text };
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // The storefront can be missing from old links; Apple then uses the US one.
  const country = /^[a-z]{2}$/i.test(parts[0] ?? '') ? parts.shift().toLowerCase() : 'us';
  const kind = parts[0]?.toLowerCase();
  // Old iTunes links write the ID as "id697194953".
  const last = parts.length > 1 ? parts[parts.length - 1].replace(/^id(?=\d+$)/, '') : '';
  const songInAlbum = url.searchParams.get('i');
  if (kind === 'album' && /^\d+$/.test(songInAlbum ?? '')) return { type: 'track', id: `${country}:${songInAlbum}` };
  if (kind === 'playlist') return /^pl\.[\w-]+$/.test(last) ? { type: 'playlist', id: `${country}:${last}` } : null;
  if (!/^\d+$/.test(last)) return null;
  return { type: TYPES[kind] ?? kind, id: `${country}:${last}` };
}

function splitId(id) {
  const [country, catalogId] = String(id).split(':');
  return { country, catalogId };
}

export function appleUrl(type, id) {
  const { country, catalogId } = splitId(id);
  const path = type === 'track' ? 'song' : type;
  return `https://music.apple.com/${country}/${path}/${catalogId}`;
}

/** Follows an apple.co short link to the Apple Music link. */
export async function resolveAppleShortLink(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, { redirect: 'follow', credentials: 'omit' });
  const direct = parseAppleLink(response.url);
  if (direct && direct.type !== 'short') return direct;
  const html = await response.text();
  const found = html.match(/https:\/\/music\.apple\.com\/[a-z]{2}\/(?:album|song|playlist|artist)\/[^"'\s<>]+/i);
  return found ? parseAppleLink(found[0].replace(/&amp;/g, '&')) : null;
}

/** Album names on Apple end with " - Single" or " - EP" for short releases. */
function albumTitle(name) {
  return String(name ?? '').replace(/ - (?:Single|EP)$/, '');
}

/** Turns an iTunes lookup result into { title, artists, album, durationSeconds }. */
export function parseAppleTrack(result) {
  if (!result?.trackName || result.wrapperType !== 'track') return null;
  const duration = Math.round(Number(result.trackTimeMillis) / 1000);
  return {
    title: result.trackName,
    artists: result.artistName ? [result.artistName] : [],
    album: result.collectionName ? albumTitle(result.collectionName) : null,
    durationSeconds: duration > 0 ? duration : null,
  };
}

/** Turns an iTunes lookup result into { title, artists, year }. */
export function parseAppleAlbum(result) {
  if (!result?.collectionName || result.wrapperType !== 'collection') return null;
  const year = Number(String(result.releaseDate ?? '').slice(0, 4));
  return {
    title: albumTitle(result.collectionName),
    artists: result.artistName ? [result.artistName] : [],
    year: Number.isInteger(year) && year > 1900 ? year : null,
  };
}

const PARSERS = { track: parseAppleTrack, album: parseAppleAlbum };

/** Reads an Apple Music song's or album's metadata with the iTunes lookup API. */
export async function fetchAppleMetadata(type, id, fetchImpl = fetch) {
  const parse = PARSERS[type];
  if (!parse) throw new Error(`No metadata source for Apple Music ${type}`);
  const { country, catalogId } = splitId(id);
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(catalogId)}&country=${country}`;
  const response = await fetchImpl(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`iTunes lookup HTTP ${response.status} for ${id}`);
  const data = await response.json();
  const metadata = parse(data?.results?.[0]);
  if (!metadata) throw new Error(`No ${type} found on Apple Music for ${id}`);
  return metadata;
}

function serverData(html) {
  const json = html.match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/)?.[1];
  if (!json) return null;
  try {
    return { data: JSON.parse(json), text: json };
  } catch {
    return null;
  }
}

/** Reads a playlist's name and songs from its public Apple Music page. */
export function parseApplePlaylist(html, country) {
  const parsed = serverData(html);
  const sections = parsed?.data?.data?.[0]?.data?.sections;
  if (!Array.isArray(sections)) return null;
  const header = sections.find((section) => section.itemKind === 'containerDetailHeaderLockup')?.items?.[0];
  const title = header?.title;
  if (!title) return null;

  const tracks = [];
  for (const section of sections.filter((s) => s.itemKind === 'trackLockup')) {
    for (const item of section.items ?? []) {
      const descriptor = item.contentDescriptor;
      const catalogId = descriptor?.identifiers?.storeAdamID;
      // Music videos can sit in playlists too: only songs are kept.
      if (descriptor?.kind !== 'song' || !/^\d+$/.test(catalogId ?? '') || !item.title) continue;
      const linked = (item.subtitleLinks ?? []).map((link) => link.title).filter(Boolean);
      const duration = Math.round(Number(item.duration) / 1000);
      tracks.push({
        source: 'apple',
        id: `${country}:${catalogId}`,
        title: item.title,
        artists: linked.length > 0 ? linked : item.artistName ? [item.artistName] : [],
        durationSeconds: duration > 0 ? duration : null,
      });
    }
  }
  const total = Number(parsed.text.match(/"trackCount":\s*(\d+)/)?.[1]);
  return { title, tracks, totalTracks: Math.max(Number.isInteger(total) ? total : 0, tracks.length) };
}

/** Reads a public Apple Music playlist: { title, tracks, totalTracks }. */
export async function fetchApplePlaylist(id, fetchImpl = fetch) {
  const { country, catalogId } = splitId(id);
  const url = `https://music.apple.com/${country}/playlist/${catalogId}`;
  const response = await fetchImpl(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const playlist = parseApplePlaylist(await response.text(), country);
  if (!playlist) throw new Error(`No playlist data found on ${url}`);
  return playlist;
}
