// YouTube Music links and parsing of the rows read from its search page.
// The search page is read in the user's own tab (see src/content/ytmusic-search.js):
// no API key and no direct call to YouTube Music's internal API.

export function searchUrl(query) {
  return `https://music.youtube.com/search?q=${encodeURIComponent(query)}`;
}

export function watchUrl(videoId) {
  return `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function albumUrl(browseId) {
  return `https://music.youtube.com/browse/${encodeURIComponent(browseId)}`;
}

export function parseDuration(text) {
  const match = String(text).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/**
 * Turns a raw row from the search page into a candidate.
 * Raw row: { title, titleHref, href, videoType, links: [{ href, text }], subtitle }, where
 * href is the row's first link, and links and subtitle come from its second line
 * ("Song • Artist • Album …").
 * Returns { videoId, title, artists, album, durationSeconds, kind } or null.
 */
export function parseResultRow(row) {
  const videoId = String(row?.titleHref ?? '').match(/[?&]v=([\w-]{11})/)?.[1];
  const title = String(row?.title ?? '').trim();
  if (!videoId || !title) return null;
  const links = row.links ?? [];
  const artists = links.filter((link) => /(^|\/)channel\//.test(link.href)).map((link) => link.text.trim());
  // Album links (browse/MPRE…) only appear on songs, whatever the page language.
  const album = links.find((link) => /(^|\/)browse\/MPRE/.test(link.href))?.text.trim() ?? null;
  const duration = String(row.subtitle ?? '')
    .split(/\s+•\s+|\s+/)
    .map(parseDuration)
    .find((value) => value !== null);
  return {
    videoId,
    title,
    artists: [...new Set(artists)],
    album,
    durationSeconds: duration ?? null,
    kind: resultKind(row.videoType, album),
  };
}

/** 'song' (audio track), 'video' (official music video) or 'ugc' (user upload). */
function resultKind(videoType, album) {
  if (videoType === 'MUSIC_VIDEO_TYPE_ATV' || album) return 'song';
  if (videoType === 'MUSIC_VIDEO_TYPE_UGC') return 'ugc';
  return 'video';
}

/** Parses rows and drops duplicates (the same song can show in several shelves). */
export function parseResultRows(rows) {
  const seen = new Map();
  for (const row of rows ?? []) {
    const candidate = parseResultRow(row);
    if (!candidate) continue;
    const previous = seen.get(candidate.videoId);
    // Keep the most informative copy.
    if (!previous || (candidate.album && !previous.album)) seen.set(candidate.videoId, candidate);
  }
  return [...seen.values()];
}

/**
 * Turns a raw row into an album candidate (albums, singles and EPs link to browse/MPRE…).
 * Returns { browseId, title, artists, year } or null.
 */
export function parseAlbumRow(row) {
  const browseId = String(row?.href ?? '').match(/(?:^|\/)browse\/(MPRE[\w-]+)/)?.[1];
  const title = String(row?.title ?? '').trim();
  if (!browseId || !title) return null;
  const artists = (row.links ?? [])
    .filter((link) => /(^|\/)channel\//.test(link.href))
    .map((link) => link.text.trim());
  // The subtitle looks like "Album • Daft Punk • 2013".
  const year = Number(String(row.subtitle ?? '').match(/\b(19|20)\d{2}\b/)?.[0]);
  return { browseId, title, artists: [...new Set(artists)], year: Number.isInteger(year) ? year : null };
}

/** Parses album rows and drops duplicates (the top result card repeats the first album). */
export function parseAlbumRows(rows) {
  const seen = new Map();
  for (const row of rows ?? []) {
    const candidate = parseAlbumRow(row);
    if (candidate && !seen.has(candidate.browseId)) seen.set(candidate.browseId, candidate);
  }
  return [...seen.values()];
}
