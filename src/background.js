// Service worker: context menu entries and messages from the popup and content scripts.
//
// Playlists open the extension's playlist page, which sends 'play-track' for each song.
//
// Flow: read the Spotify track or album, open a YouTube Music search in a new tab and
// remember what to look for in that tab. The search page script then sends the visible
// results back, the best match is picked here, and the page opens it.

import { prepareSpotifyLink, prepareTrack, UnsupportedLinkError } from './lib/resolve.js';
import { parseSpotifyLink } from './lib/spotify.js';
import { albumUrl, parseAlbumRows, parseResultRows, watchUrl } from './lib/ytmusic.js';
import { pickBestAlbum, pickBestMatch } from './lib/match.js';

/** How to find each Spotify type among the search results, and where the match lives. */
const MATCHERS = {
  track: {
    pick: (item, rows) => pickBestMatch(item, parseResultRows(rows)),
    target: (candidate) => ({ kind: 'song', id: candidate.videoId }),
  },
  album: {
    pick: (item, rows) => pickBestAlbum(item, parseAlbumRows(rows)),
    target: (candidate) => ({ kind: 'album', id: candidate.browseId }),
  },
};

function targetUrl(target) {
  return target.kind === 'album' ? albumUrl(target.id) : watchUrl(target.id);
}

const MENU_LINK = 'open-link-in-ytmusic';
const MENU_PAGE = 'open-page-in-ytmusic';
const SPOTIFY_LINK_PATTERNS = ['https://open.spotify.com/*', 'https://spotify.link/*', 'https://spoti.fi/*'];
const PENDING_TTL_MS = 2 * 60 * 1000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_LINK,
      title: chrome.i18n.getMessage('menuOpenLink'),
      contexts: ['link'],
      targetUrlPatterns: SPOTIFY_LINK_PATTERNS,
    });
    chrome.contextMenus.create({
      id: MENU_PAGE,
      title: chrome.i18n.getMessage('menuOpenPage'),
      contexts: ['page'],
      documentUrlPatterns: ['https://open.spotify.com/*'],
    });
  });
});

// Session storage survives the service worker going to sleep, and is cleared with the browser.
const store = {
  async get(key) {
    return (await chrome.storage.session.get(key))[key];
  },
  set: (key, value) => chrome.storage.session.set({ [key]: value }),
  remove: (key) => chrome.storage.session.remove(key),
};

async function prepareCached(link) {
  const key = `prepared:${link}`;
  const cached = await store.get(key);
  if (cached) return cached;
  const prepared = await prepareSpotifyLink(link);
  await store.set(key, prepared);
  return prepared;
}

async function openInYouTubeMusic(link, sourceTab) {
  const prepared = await prepareCached(link);
  if (prepared.type === 'playlist') {
    // Playlists open the extension's own page, which lists the songs.
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`src/playlist/playlist.html?id=${encodeURIComponent(prepared.spotifyId)}`),
      index: sourceTab ? sourceTab.index + 1 : undefined,
      openerTabId: sourceTab?.id,
    });
    return prepared;
  }
  return openPrepared(prepared, { sourceTab });
}

/** Opens the YouTube Music tab used by a playlist page, or a new one if it was closed. */
async function playerTab(playlistTab, url) {
  const key = `player:${playlistTab.id}`;
  const tabId = await store.get(key);
  if (tabId !== undefined) {
    try {
      return await chrome.tabs.update(tabId, { url, active: true });
    } catch {
      // The tab was closed: open a new one below.
    }
  }
  const tab = await chrome.tabs.create({ url, index: playlistTab.index + 1, openerTabId: playlistTab.id });
  await store.set(key, tab.id);
  return tab;
}

/**
 * Opens a prepared track or album: straight to the match when it is known,
 * else on a YouTube Music search that the search page script finishes.
 * With reuseTab, songs from a playlist page all play in the same tab.
 */
async function openPrepared(prepared, { sourceTab, reuseTab = false }) {
  const matchKey = `match:${prepared.type}:${prepared.spotifyId}`;
  const known = await store.get(matchKey);
  const url = known ? targetUrl(known) : prepared.searchUrl;
  const tab = reuseTab
    ? await playerTab(sourceTab, url)
    : await chrome.tabs.create({ url, index: sourceTab ? sourceTab.index + 1 : undefined, openerTabId: sourceTab?.id });
  if (known) await store.remove(`pending:${tab.id}`);
  else await store.set(`pending:${tab.id}`, { type: prepared.type, matchKey, item: prepared.item, createdAt: Date.now() });
  return prepared;
}

async function getPending(tabId) {
  const pending = await store.get(`pending:${tabId}`);
  if (!pending) return null;
  if (Date.now() - pending.createdAt > PENDING_TTL_MS) {
    await store.remove(`pending:${tabId}`);
    return null;
  }
  return pending;
}

/** Returns { target: { kind: 'song' | 'album', id } } or { target: null } when nothing is close enough. */
async function pickMatch(tabId, rows) {
  const pending = await getPending(tabId);
  const matcher = MATCHERS[pending?.type];
  if (!matcher) return { target: null };
  await store.remove(`pending:${tabId}`);
  const best = matcher.pick(pending.item, rows);
  if (!best) return { target: null };
  const target = matcher.target(best.candidate);
  await store.set(pending.matchKey, target);
  return { target, score: best.score };
}

function errorMessage(error) {
  if (error instanceof UnsupportedLinkError) {
    return error.type === 'none'
      ? chrome.i18n.getMessage('errorNotSpotify')
      : chrome.i18n.getMessage('errorUnsupportedType', [error.type]);
  }
  return chrome.i18n.getMessage('errorGeneric');
}

async function setBadge(tabId, text, title) {
  if (tabId === undefined) return;
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#FF804D' });
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setTitle({ tabId, title: title ?? chrome.i18n.getMessage('extName') });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const link = info.menuItemId === MENU_LINK ? info.linkUrl : info.pageUrl;
  try {
    if (!parseSpotifyLink(link)) throw new UnsupportedLinkError('none');
    await openInYouTubeMusic(link, tab);
    await setBadge(tab?.id, '');
  } catch (error) {
    console.warn('Could not open in YouTube Music', error);
    // No page UI here, so the error shows on the toolbar icon.
    await setBadge(tab?.id, '!', errorMessage(error));
  }
});

const handlers = {
  'open-in-ytmusic': (message, sender) => openInYouTubeMusic(message.link, sender.tab).then(() => ({ ok: true })),
  'play-track': (message, sender) =>
    openPrepared(prepareTrack(message.track), { sourceTab: sender.tab, reuseTab: true }).then(() => ({ ok: true })),
  'get-pending': (message, sender) => getPending(sender.tab?.id).then((pending) => ({ pending: Boolean(pending) })),
  'pick-match': (message, sender) => pickMatch(sender.tab?.id, message.rows),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message, sender)
    .then(sendResponse)
    .catch((error) => {
      console.warn(`Message ${message.type} failed`, error);
      sendResponse({ ok: false, error: errorMessage(error) });
    });
  return true; // Keeps the channel open for the async response.
});
