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

/** Extracts track metadata from the Spotify embed player page (its __NEXT_DATA__ JSON). */
export function parseEmbedMetadata(html) {
  const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!json) return null;
  let entity;
  try {
    entity = JSON.parse(json)?.props?.pageProps?.state?.data?.entity;
  } catch {
    return null;
  }
  const title = entity?.name ?? entity?.title;
  if (!title) return null;
  const duration = Number(entity.duration);
  return {
    title,
    artists: (entity.artists ?? []).map((artist) => artist?.name).filter(Boolean),
    album: null,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration / 1000) : null,
  };
}

/**
 * Reads a track's metadata. Tries the public track page first, then the embed player page.
 * Requests go without cookies: when signed in to Spotify, the track page can come back
 * without the metadata tags.
 */
export async function fetchTrackMetadata(id, fetchImpl = fetch) {
  const sources = [
    { url: trackUrl(id), parse: parseTrackMetadata },
    { url: `https://open.spotify.com/embed/track/${id}`, parse: parseEmbedMetadata },
  ];
  const failures = [];
  for (const { url, parse } of sources) {
    try {
      const response = await fetchImpl(url, { credentials: 'omit' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const metadata = parse(await response.text());
      if (metadata) return metadata;
      failures.push(`${url}: no track metadata`);
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
    }
  }
  throw new Error(`Could not read the Spotify track. ${failures.join('; ')}`);
}
