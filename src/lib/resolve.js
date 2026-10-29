// Turns a Spotify link into what is needed to find the song on YouTube Music.

import { fetchTrackMetadata, parseSpotifyLink, resolveShortLink } from './spotify.js';
import { searchUrl } from './ytmusic.js';
import { searchQuery } from './match.js';

export class UnsupportedLinkError extends Error {
  constructor(type) {
    super(`Unsupported Spotify link type: ${type}`);
    this.type = type;
  }
}

/**
 * Reads the Spotify track behind a link.
 * Returns { spotifyId, track, query, searchUrl }. The song itself is then picked
 * on the YouTube Music search page, in the user's tab.
 */
export async function prepareSpotifyLink(input, { fetchImpl = fetch } = {}) {
  let link = parseSpotifyLink(input);
  if (link?.type === 'short') link = await resolveShortLink(link.url, fetchImpl);
  if (!link) throw new UnsupportedLinkError('none');
  if (link.type !== 'track') throw new UnsupportedLinkError(link.type);

  const track = await fetchTrackMetadata(link.id, fetchImpl);
  const query = searchQuery(track);
  return { spotifyId: link.id, track, query, searchUrl: searchUrl(query) };
}
