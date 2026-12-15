// Playlist page: lists the songs of a Spotify, Deezer or Apple Music playlist. Each "Play" button opens the
// song in YouTube Music, always in the same tab.

import { fetchPlaylist, SOURCES } from '../lib/resolve.js';

const t = (key, substitutions) => chrome.i18n.getMessage(key, substitutions);
const eyebrowEl = document.getElementById('eyebrow');
const titleEl = document.getElementById('title');
const metaEl = document.getElementById('meta');
const noteEl = document.getElementById('note');
const statusEl = document.getElementById('status');
const listEl = document.getElementById('tracks');
const saveBox = document.getElementById('save-box');
const saveButton = document.getElementById('save');
const saveStatus = document.getElementById('save-status');

for (const element of document.querySelectorAll('[data-i18n]')) {
  element.textContent = t(element.dataset.i18n);
}

function formatDuration(seconds) {
  if (!seconds) return '';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function showError(text) {
  statusEl.textContent = text;
  statusEl.classList.add('error');
}

function markCurrent(row) {
  for (const previous of listEl.querySelectorAll('.track.current')) {
    previous.classList.remove('current');
    previous.querySelector('.badge')?.remove();
  }
  row.classList.add('current');
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = t('playlistNowPlaying');
  row.querySelector('.song').append(badge);
}

function trackRow(track, index) {
  const row = document.createElement('li');
  row.className = 'track';

  const number = document.createElement('span');
  number.className = 'number';
  number.textContent = String(index + 1);

  const names = document.createElement('span');
  names.className = 'names';
  const song = document.createElement('span');
  song.className = 'song';
  song.textContent = track.title;
  const artists = document.createElement('span');
  artists.className = 'artists';
  artists.textContent = track.artists.join(', ');
  names.append(song, artists);

  const duration = document.createElement('span');
  duration.className = 'duration';
  duration.textContent = formatDuration(track.durationSeconds);

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'play';
  play.textContent = t('playlistPlay');
  play.setAttribute('aria-label', `${t('playlistPlay')}: ${track.title} — ${track.artists.join(', ')}`);
  play.addEventListener('click', async () => {
    play.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'play-track', track });
      if (response?.ok) markCurrent(row);
      else showError(response?.error ?? t('errorGeneric'));
    } finally {
      play.disabled = false;
    }
  });

  row.append(number, names, duration, play);
  return row;
}

/** Fills the save status box: a line of text, plus optional progress and extra nodes. */
function showSave({ text, kind = '', progress, extra = [] }) {
  const line = document.createElement('p');
  line.textContent = text;
  const nodes = [line];
  if (progress) {
    const bar = document.createElement('progress');
    bar.max = progress.total;
    bar.value = progress.done;
    nodes.push(bar);
  }
  saveStatus.className = `save-status ${kind}`;
  saveStatus.replaceChildren(...nodes, ...extra);
}

function settingsButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link-button';
  button.textContent = t('saveOpenSettings');
  button.addEventListener('click', () => chrome.runtime.openOptionsPage());
  return button;
}

function missingList(tracks) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = t('saveMissingTitle', [String(tracks.length)]);
  const list = document.createElement('ul');
  for (const track of tracks) {
    const item = document.createElement('li');
    item.textContent = `${track.title} — ${track.artists.join(', ')}`;
    list.append(item);
  }
  details.append(summary, list);
  return details;
}

function onSaveProgress(message) {
  const count = (done, total) => [String(done), String(total)];
  if (message.phase === 'auth') showSave({ text: t('saveSignIn') });
  else if (message.phase === 'search') {
    showSave({ text: t('saveSearching', count(message.done, message.total)), progress: message });
  } else if (message.phase === 'add') {
    showSave({ text: t('saveAdding', count(message.done, message.total)), progress: message });
  } else if (message.phase === 'done') {
    const open = document.createElement('a');
    open.href = message.url;
    open.target = '_blank';
    open.rel = 'noopener';
    open.textContent = t('saveOpen');
    const extra = [open];
    if (message.missing.length > 0) extra.push(missingList(message.missing));
    const text = t('saveDone', count(message.added, message.total)) + (message.quotaReached ? ` ${t('saveQuota')}` : '');
    showSave({ text, kind: 'ok', extra });
  } else if (message.phase === 'error') {
    const extra = message.errorKey === 'saveSetupNeeded' ? [settingsButton()] : [];
    showSave({ text: t(message.errorKey), kind: 'error', extra });
  }
}

/** Saves the playlist through the service worker; the port stays open until the save ends. */
function savePlaylist(source, id, playlist) {
  saveButton.disabled = true;
  const port = chrome.runtime.connect({ name: 'save-playlist' });
  // Pings keep the service worker awake during a long save.
  const ping = setInterval(() => port.postMessage({ type: 'ping' }), 20000);
  const finish = () => {
    clearInterval(ping);
    saveButton.disabled = false;
    port.disconnect();
  };
  port.onMessage.addListener((message) => {
    onSaveProgress(message);
    if (message.phase === 'done' || message.phase === 'error') finish();
  });
  port.onDisconnect.addListener(() => {
    clearInterval(ping);
    saveButton.disabled = false;
  });
  port.postMessage({ type: 'save', source, id, title: playlist.title, tracks: playlist.tracks });
}

async function load() {
  const params = new URLSearchParams(location.search);
  const source = params.get('source') ?? 'spotify';
  const id = params.get('id') ?? '';
  const service = SOURCES[source];
  if (!service?.validId(id)) {
    showError(t('errorNotMusicLink'));
    return;
  }
  eyebrowEl.textContent = t('playlistEyebrow', [service.name]);
  statusEl.textContent = t('playlistLoading');
  try {
    const playlist = await fetchPlaylist(source, id);
    statusEl.textContent = '';
    document.title = `${playlist.title} · YouTube Music`;
    titleEl.textContent = playlist.title;

    metaEl.textContent = `${t('playlistCount', [String(playlist.totalTracks)])} · `;
    const sourceLink = document.createElement('a');
    sourceLink.href = service.url('playlist', id);
    sourceLink.textContent = t('playlistOpenSource', [service.name]);
    metaEl.append(sourceLink);

    if (playlist.totalTracks > playlist.tracks.length) {
      noteEl.textContent = t('playlistTruncated', [String(playlist.tracks.length), String(playlist.totalTracks)]);
      noteEl.hidden = false;
    }
    listEl.append(...playlist.tracks.map(trackRow));
    saveBox.hidden = false;
    saveButton.addEventListener('click', () => savePlaylist(source, id, playlist));
  } catch (error) {
    console.warn('Could not load the playlist', error);
    showError(t('playlistError'));
  }
}

load();
