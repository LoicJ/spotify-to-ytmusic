// Turns a Spotify, Deezer or Apple Music link into what is needed to find it on YouTube Music.

import { fetchPlaylist as fetchSpotifyPlaylist, fetchSpotifyMetadata, parseSpotifyLink, resolveShortLink } from './spotify.js';
import { deezerUrl, fetchDeezerMetadata, fetchDeezerPlaylist, parseDeezerLink, resolveDeezerShortLink } from './deezer.js';
import { appleUrl, fetchAppleMetadata, fetchApplePlaylist, parseAppleLink, resolveAppleShortLink } from './apple.js';
import { searchUrl } from './ytmusic.js';
import { searchQuery } from './match.js';

export const SUPPORTED_TYPES = ['track', 'album', 'playlist'];

/** What differs between the music services the extension reads. */
export const SOURCES = {
  spotify: {
    name: 'Spotify',
    parse: parseSpotifyLink,
    resolveShortLink,
    fetchMetadata: fetchSpotifyMetadata,
    fetchPlaylist: fetchSpotifyPlaylist,
    url: (type, id) => `https://open.spotify.com/${type}/${id}`,
    validId: (id) => /^[A-Za-z0-9]{22}$/.test(id),
  },
  deezer: {
    name: 'Deezer',
    parse: parseDeezerLink,
    resolveShortLink: resolveDeezerShortLink,
    fetchMetadata: fetchDeezerMetadata,
    fetchPlaylist: fetchDeezerPlaylist,
    url: deezerUrl,
    validId: (id) => /^\d{1,20}$/.test(id),
  },
  apple: {
    name: 'Apple Music',
    parse: parseAppleLink,
    resolveShortLink: resolveAppleShortLink,
    fetchMetadata: fetchAppleMetadata,
    fetchPlaylist: fetchApplePlaylist,
    url: appleUrl,
    validId: (id) => /^[a-z]{2}:(?:\d{1,20}|pl\.[\w-]{1,100})$/.test(id),
  },
};

export class UnsupportedLinkError extends Error {
  constructor(type) {
    super(`Unsupported music link type: ${type}`);
    this.type = type;
  }
}

/** Parses a Spotify, Deezer or Apple Music link: { source, type, id }, { source, type: 'short', url }, or null. */
export function parseMusicLink(input) {
  for (const [source, { parse }] of Object.entries(SOURCES)) {
    const link = parse(input);
    if (link) return { source, ...link };
  }
  return null;
}

/**
 * Reads the track or album behind a link.
 * Returns { source, type, id, item, query, searchUrl }, where item is the metadata
 * ({ title, artists, … }). The match itself is picked on the YouTube Music search
 * page, in the user's tab. Playlists return { source, type: 'playlist', id } only:
 * the extension's playlist page reads their tracks.
 */
export async function prepareLink(input, { fetchImpl = fetch } = {}) {
  let link = parseMusicLink(input);
  if (link?.type === 'short') {
    const resolved = await SOURCES[link.source].resolveShortLink(link.url, fetchImpl);
    link = resolved ? { source: link.source, ...resolved } : null;
  }
  if (!link) throw new UnsupportedLinkError('none');
  if (!SUPPORTED_TYPES.includes(link.type)) throw new UnsupportedLinkError(link.type);
  const { source, type, id } = link;
  if (type === 'playlist') return { source, type, id };

  const item = await SOURCES[source].fetchMetadata(type, id, fetchImpl);
  const query = searchQuery(item);
  return { source, type, id, item, query, searchUrl: searchUrl(query) };
}

/** Builds the same result as prepareLink for a track already read from a playlist. */
export function prepareTrack(track) {
  const { source, id, ...item } = track;
  const query = searchQuery(item);
  return { source, type: 'track', id, item, query, searchUrl: searchUrl(query) };
}

/** Reads a playlist from its source: { title, tracks, totalTracks }. */
export function fetchPlaylist(source, id, fetchImpl = fetch) {
  const service = SOURCES[source];
  if (!service) throw new UnsupportedLinkError(source);
  return service.fetchPlaylist(id, fetchImpl);
}
