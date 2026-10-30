// Playlist page: lists the songs of a Spotify playlist. Each "Play" button opens the
// song in YouTube Music, always in the same tab.

import { fetchPlaylist } from '../lib/spotify.js';

const t = (key, substitutions) => chrome.i18n.getMessage(key, substitutions);
const titleEl = document.getElementById('title');
const metaEl = document.getElementById('meta');
const noteEl = document.getElementById('note');
const statusEl = document.getElementById('status');
const listEl = document.getElementById('tracks');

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

async function load() {
  const id = new URLSearchParams(location.search).get('id') ?? '';
  if (!/^[A-Za-z0-9]{22}$/.test(id)) {
    showError(t('errorNotSpotify'));
    return;
  }
  statusEl.textContent = t('playlistLoading');
  try {
    const playlist = await fetchPlaylist(id);
    statusEl.textContent = '';
    document.title = `${playlist.title} · YouTube Music`;
    titleEl.textContent = playlist.title;

    metaEl.textContent = `${t('playlistCount', [String(playlist.totalTracks)])} · `;
    const spotifyLink = document.createElement('a');
    spotifyLink.href = `https://open.spotify.com/playlist/${id}`;
    spotifyLink.textContent = t('playlistOpenSpotify');
    metaEl.append(spotifyLink);

    if (playlist.totalTracks > playlist.tracks.length) {
      noteEl.textContent = t('playlistTruncated', [String(playlist.tracks.length), String(playlist.totalTracks)]);
      noteEl.hidden = false;
    }
    listEl.append(...playlist.tracks.map(trackRow));
  } catch (error) {
    console.warn('Could not load the playlist', error);
    showError(t('playlistError'));
  }
}

load();
