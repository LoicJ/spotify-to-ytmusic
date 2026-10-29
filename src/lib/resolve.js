// Turns a Spotify link into what is needed to find it on YouTube Music.

import { fetchSpotifyMetadata, parseSpotifyLink, resolveShortLink } from './spotify.js';
import { searchUrl } from './ytmusic.js';
import { searchQuery } from './match.js';

export const SUPPORTED_TYPES = ['track', 'album'];

export class UnsupportedLinkError extends Error {
  constructor(type) {
    super(`Unsupported Spotify link type: ${type}`);
    this.type = type;
  }
}

/**
 * Reads the Spotify track or album behind a link.
 * Returns { type, spotifyId, item, query, searchUrl }, where item is the metadata
 * ({ title, artists, … }). The match itself is picked on the YouTube Music search
 * page, in the user's tab.
 */
export async function prepareSpotifyLink(input, { fetchImpl = fetch } = {}) {
  let link = parseSpotifyLink(input);
  if (link?.type === 'short') link = await resolveShortLink(link.url, fetchImpl);
  if (!link) throw new UnsupportedLinkError('none');
  if (!SUPPORTED_TYPES.includes(link.type)) throw new UnsupportedLinkError(link.type);

  const item = await fetchSpotifyMetadata(link.type, link.id, fetchImpl);
  const query = searchQuery(item);
  return { type: link.type, spotifyId: link.id, item, query, searchUrl: searchUrl(query) };
}
