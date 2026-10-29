// YouTube Music links and parsing of the rows read from its search page.
// The search page is read in the user's own tab (see src/content/ytmusic-search.js):
// no API key and no direct call to YouTube Music's internal API.

export function searchUrl(query) {
  return `https://music.youtube.com/search?q=${encodeURIComponent(query)}`;
}

export function watchUrl(videoId) {
  return `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function parseDuration(text) {
  const match = String(text).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/**
 * Turns a raw row from the search page into a candidate.
 * Raw row: { title, titleHref, links: [{ href, text }], subtitle }, where links
 * and subtitle come from the row's second line ("Song • Artist • Album …").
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
