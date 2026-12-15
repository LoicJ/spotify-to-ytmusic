// Service worker: context menu entries and messages from the popup and content scripts.
//
// Playlists open the extension's playlist page, which sends 'play-track' for each song,
// and can save the playlist to YouTube Music through a 'save-playlist' port.
//
// Flow: read the Spotify, Deezer or Apple Music track or album, open a YouTube Music search in a new tab and
// remember what to look for in that tab. The search page script then sends the visible
// results back, the best match is picked here, and the page opens it.

import { parseMusicLink, prepareLink, prepareTrack, SOURCES, UnsupportedLinkError } from './lib/resolve.js';
import { albumUrl, parseAlbumRows, parseResultRows, watchUrl } from './lib/ytmusic.js';
import { pickBestAlbum, pickBestMatch } from './lib/match.js';
import {
  addToPlaylist,
  authUrl,
  channelName,
  createPlaylist,
  parseAuthRedirect,
  playlistUrl,
  SetupNeededError,
  YouTubeApiError,
} from './lib/youtube-api.js';

/** How to find each type of link among the search results, and where the match lives. */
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
const LINK_PATTERNS = [
  'https://open.spotify.com/*',
  'https://spotify.link/*',
  'https://spoti.fi/*',
  'https://www.deezer.com/*',
  'https://deezer.com/*',
  'https://link.deezer.com/*',
  'https://deezer.page.link/*',
  'https://dzr.page.link/*',
  'https://music.apple.com/*',
  'https://geo.music.apple.com/*',
  'https://itunes.apple.com/*',
  'https://apple.co/*',
];
const PAGE_PATTERNS = ['https://open.spotify.com/*', 'https://www.deezer.com/*', 'https://music.apple.com/*'];
const PENDING_TTL_MS = 2 * 60 * 1000;
const RESOLVE_TIMEOUT_MS = 30 * 1000;
// The OAuth client ID lives in local storage, set on the settings page; the token in session storage.
const CLIENT_ID_KEY = 'googleClientId';
const TOKEN_KEY = 'youtube-token';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_LINK,
      title: chrome.i18n.getMessage('menuOpenLink'),
      contexts: ['link'],
      targetUrlPatterns: LINK_PATTERNS,
    });
    chrome.contextMenus.create({
      id: MENU_PAGE,
      title: chrome.i18n.getMessage('menuOpenPage'),
      contexts: ['page'],
      documentUrlPatterns: PAGE_PATTERNS,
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
  const prepared = await prepareLink(link);
  await store.set(key, prepared);
  return prepared;
}

async function openInYouTubeMusic(link, sourceTab) {
  const prepared = await prepareCached(link);
  if (prepared.type === 'playlist') {
    // Playlists open the extension's own page, which lists the songs.
    await chrome.tabs.create({
      url: chrome.runtime.getURL(
        `src/playlist/playlist.html?source=${prepared.source}&id=${encodeURIComponent(prepared.id)}`,
      ),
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
  const matchKey = `match:${prepared.source}:${prepared.type}:${prepared.id}`;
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

/** Searches waiting for their result while a playlist is saved, by tab ID. */
const resolveWaiters = new Map();

/**
 * Returns { target: { kind: 'song' | 'album', id } } or { target: null } when nothing is close enough.
 * For a search made while saving a playlist, the result goes to the waiting save and the page stays put.
 */
async function pickMatch(tabId, rows) {
  const pending = await getPending(tabId);
  const matcher = MATCHERS[pending?.type];
  if (!matcher) return { target: null };
  await store.remove(`pending:${tabId}`);
  const best = matcher.pick(pending.item, rows);
  const target = best ? matcher.target(best.candidate) : null;
  if (target) await store.set(pending.matchKey, target);
  if (pending.mode === 'resolve') {
    resolveWaiters.get(tabId)?.(target);
    return { target: null, silent: true };
  }
  return { target, score: best?.score };
}

/** Finds a playlist song's YouTube video ID with a search in the given tab, or null. */
async function resolveTrack(track, tabId) {
  const prepared = prepareTrack(track);
  const matchKey = `match:${prepared.source}:track:${prepared.id}`;
  const known = await store.get(matchKey);
  if (known) return known.id;
  const result = new Promise((resolve) => {
    const timer = setTimeout(() => finish(null), RESOLVE_TIMEOUT_MS);
    function finish(target) {
      clearTimeout(timer);
      resolveWaiters.delete(tabId);
      resolve(target);
    }
    resolveWaiters.set(tabId, finish);
  });
  await store.set(`pending:${tabId}`, {
    type: 'track',
    mode: 'resolve',
    matchKey,
    item: prepared.item,
    createdAt: Date.now(),
  });
  await chrome.tabs.update(tabId, { url: prepared.searchUrl });
  return (await result)?.id ?? null;
}

async function getClientId() {
  return (await chrome.storage.local.get(CLIENT_ID_KEY))[CLIENT_ID_KEY] ?? null;
}

async function signIn(clientId, interactive) {
  const url = authUrl({ clientId, redirectUri: chrome.identity.getRedirectURL(), interactive });
  return parseAuthRedirect(await chrome.identity.launchWebAuthFlow({ url, interactive }));
}

/** Returns a Google access token: cached, else a silent sign-in, else (when allowed) the sign-in window. */
async function getAccessToken({ interactive }) {
  const cached = await store.get(TOKEN_KEY);
  if (cached && cached.expiresAt - Date.now() > 60 * 1000) return cached.accessToken;
  const clientId = await getClientId();
  if (!clientId) throw new SetupNeededError();
  let token;
  try {
    token = await signIn(clientId, false);
  } catch (error) {
    if (!interactive) throw error;
    token = await signIn(clientId, true);
  }
  await store.set(TOKEN_KEY, token);
  return token.accessToken;
}

/** Runs an API call with a token; on 401 (token revoked or expired), signs in again once. */
async function withToken(apiCall) {
  try {
    return await apiCall(await getAccessToken({ interactive: true }));
  } catch (error) {
    if (!(error instanceof YouTubeApiError) || error.status !== 401) throw error;
    await store.remove(TOKEN_KEY);
    return apiCall(await getAccessToken({ interactive: true }));
  }
}

// A new client ID needs a new sign-in.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && CLIENT_ID_KEY in changes) store.remove(TOKEN_KEY);
});

function saveErrorKey(error) {
  if (error instanceof SetupNeededError) return 'saveSetupNeeded';
  if (error instanceof YouTubeApiError) {
    if (error.isQuota) return 'saveQuota';
    if (error.reason === 'youtubeSignupRequired') return 'saveNoChannel';
    return 'errorGeneric';
  }
  return /sign-in|authoriz|user/i.test(error?.message ?? '') ? 'saveAuthFailed' : 'errorGeneric';
}

/**
 * Saves a playlist to the user's YouTube Music library: finds every song with a search in a
 * small separate window (kept visible so the page renders), then creates a private playlist.
 * Progress goes back over the port; closing the playlist page stops the save.
 */
async function savePlaylist(port, { source, id, title, tracks }) {
  let stopped = false;
  let windowId;
  const closeWindow = async () => {
    if (windowId === undefined) return;
    const id = windowId;
    windowId = undefined;
    await chrome.windows.remove(id).catch(() => {});
  };
  port.onDisconnect.addListener(() => {
    stopped = true;
    closeWindow();
  });
  const post = (message) => {
    if (!stopped) port.postMessage(message);
  };

  try {
    // Sign in first, so a setup problem shows before the long search.
    post({ phase: 'auth' });
    await getAccessToken({ interactive: true });

    const found = [];
    const missing = [];
    const searchWindow = await chrome.windows.create({ url: 'about:blank', focused: false, type: 'popup', width: 480, height: 640 });
    windowId = searchWindow.id;
    const tabId = searchWindow.tabs[0].id;
    for (const [index, track] of tracks.entries()) {
      if (stopped) return;
      post({ phase: 'search', done: index, total: tracks.length });
      const videoId = await resolveTrack(track, tabId);
      if (videoId) found.push({ track, videoId });
      else missing.push(track);
    }
    await closeWindow();
    if (stopped) return;
    if (found.length === 0) {
      post({ phase: 'error', errorKey: 'saveNoneFound' });
      return;
    }

    post({ phase: 'add', done: 0, total: found.length });
    const service = SOURCES[source] ?? SOURCES.spotify;
    const description = chrome.i18n.getMessage('savePlaylistDescription', [service.name, service.url('playlist', id)]);
    const playlistId = await withToken((token) => createPlaylist(token, { title, description }));
    let added = 0;
    let quotaReached = false;
    for (const [index, { track, videoId }] of found.entries()) {
      if (stopped) return;
      try {
        await withToken((token) => addToPlaylist(token, playlistId, videoId));
        added += 1;
      } catch (error) {
        if (error instanceof YouTubeApiError && error.isQuota) {
          // The rest cannot be added today.
          missing.push(...found.slice(index).map((entry) => entry.track));
          quotaReached = true;
          break;
        }
        console.warn('Could not add a song to the playlist', videoId, error);
        missing.push(track);
      }
      post({ phase: 'add', done: index + 1, total: found.length });
    }
    post({ phase: 'done', url: playlistUrl(playlistId), added, total: tracks.length, missing, quotaReached });
  } catch (error) {
    console.warn('Could not save the playlist', error);
    post({ phase: 'error', errorKey: saveErrorKey(error) });
  } finally {
    await closeWindow();
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'save-playlist') return;
  port.onMessage.addListener((message) => {
    // The page pings now and then, which keeps this service worker awake during a long save.
    if (message?.type === 'save') savePlaylist(port, message);
  });
});

function errorMessage(error) {
  if (error instanceof UnsupportedLinkError) {
    return error.type === 'none'
      ? chrome.i18n.getMessage('errorNotMusicLink')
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
    if (!parseMusicLink(link)) throw new UnsupportedLinkError('none');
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
  'youtube-status': async () => ({
    ok: true,
    clientId: await getClientId(),
    redirectUri: chrome.identity.getRedirectURL(),
  }),
  'youtube-test': async () => {
    await store.remove(TOKEN_KEY);
    const channel = await withToken((token) => channelName(token));
    return { ok: true, channel };
  },
  'youtube-sign-out': async () => {
    await store.remove(TOKEN_KEY);
    return { ok: true };
  },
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
