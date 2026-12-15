// Scores YouTube Music results against a Spotify, Deezer or Apple Music track and picks the best one.

export const MIN_SCORE = 0.6;

const NOISE = /\b(feat|ft|featuring|remaster(ed)?|\d{4} remaster(ed)?|single version|album version|mono|stereo)\b/g;

/** Lowercases, strips accents, punctuation and common noise words. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Removes "(feat. X)", "[Live]", "- Remastered 2009" style suffixes from a title. */
export function coreTitle(title) {
  return String(title ?? '')
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(/\s+-\s+.*$/, '')
    .trim();
}

function tokens(text) {
  return new Set(normalize(text).split(' ').filter(Boolean));
}

/** Dice coefficient on word sets, 0..1. */
export function similarity(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const token of ta) if (tb.has(token)) shared += 1;
  return (2 * shared) / (ta.size + tb.size);
}

const VERSION_WORDS = ['remix', 'live', 'acoustic', 'instrumental', 'karaoke', 'cover', 'edit', 'extended', 'sped', 'slowed', 'nightcore', 'acapella', 'deluxe', 'anniversary', 'drumless'];

function titleScore(track, candidate) {
  const full = similarity(track.title, candidate.title);
  const core = similarity(coreTitle(track.title), coreTitle(candidate.title));
  // Version words (remix, live, radio edit…) must agree, or the score drops.
  const a = tokens(track.title);
  const b = tokens(candidate.title);
  const mismatch = VERSION_WORDS.some((word) => a.has(word) !== b.has(word));
  // The core title matters most; the full title breaks ties ("Song" vs "Song (2022 Remaster)").
  return (0.75 * core + 0.25 * full) * (mismatch ? 0.6 : 1);
}

function artistScore(track, candidate) {
  if (track.artists.length === 0 || candidate.artists.length === 0) return 0;
  const theirs = candidate.artists.map(normalize);
  const found = track.artists.filter((artist) => {
    const name = normalize(artist);
    return theirs.some((other) => other === name || other.includes(name) || name.includes(other));
  });
  // The main artist counts most.
  return found.includes(track.artists[0]) ? 0.7 + 0.3 * (found.length / track.artists.length) : found.length > 0 ? 0.5 : 0;
}

/** 0..1, or null when a duration is missing (song rows on the search page show none). */
function durationScore(track, candidate) {
  if (!track.durationSeconds || !candidate.durationSeconds) return null;
  const gap = Math.abs(track.durationSeconds - candidate.durationSeconds);
  if (gap <= 3) return 1;
  if (gap >= 30) return 0;
  return 1 - (gap - 3) / 27;
}

// Small edge for audio tracks over music videos (which often have intros and outros),
// and a penalty for user uploads (lyrics videos, loops, covers).
const KIND_ADJUSTMENT = { song: 0.05, video: 0, ugc: -0.1 };

export function scoreCandidate(track, candidate) {
  const duration = durationScore(track, candidate);
  let score = 0.5 * titleScore(track, candidate) + 0.35 * artistScore(track, candidate);
  // Without a duration, the score is based on title and artists only.
  score = duration === null ? score / 0.85 : score + 0.15 * duration;
  return score + (KIND_ADJUSTMENT[candidate.kind] ?? 0);
}

/** Scores an album result: title and artists, plus the release year when both sides have it. */
export function scoreAlbumCandidate(album, candidate) {
  let score = 0.55 * titleScore(album, candidate) + 0.35 * artistScore(album, candidate);
  if (!album.year || !candidate.year) return score / 0.9;
  const gap = Math.abs(album.year - candidate.year);
  return score + 0.1 * (gap === 0 ? 1 : gap === 1 ? 0.5 : 0);
}

/** Returns { candidate, score } for the best result, or null when none is good enough. */
export function pickBestMatch(track, candidates, minScore = MIN_SCORE) {
  return pickBest(track, candidates, minScore, scoreCandidate);
}

export function pickBestAlbum(album, candidates, minScore = MIN_SCORE) {
  return pickBest(album, candidates, minScore, scoreAlbumCandidate);
}

function pickBest(item, candidates, minScore, scoreFn) {
  let best = null;
  for (const candidate of candidates) {
    const score = scoreFn(item, candidate);
    if (!best || score > best.score) best = { candidate, score };
  }
  return best && best.score >= minScore ? best : null;
}

/** Builds the search text: main artist and title, without "(feat. X)" but keeping "- Remix" and the like. */
export function searchQuery(track) {
  const title = track.title.replace(/\s*[([](?:feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '').trim();
  return `${track.artists[0] ?? ''} ${title || track.title}`.trim();
}
