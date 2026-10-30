// Popup: paste a Spotify link (prefilled from the current tab when it is one) and open it.

import { parseSpotifyLink } from '../lib/spotify.js';

const form = document.getElementById('form');
const input = document.getElementById('link');
const submit = document.getElementById('submit');
const status = document.getElementById('status');

for (const element of document.querySelectorAll('[data-i18n]')) {
  element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
}
input.placeholder = chrome.i18n.getMessage('popupPlaceholder');
document.getElementById('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

function showStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('error', isError);
}

// Prefill with the current tab when it is a Spotify page (activeTab gives access to its URL).
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  if (tab?.url && parseSpotifyLink(tab.url)) input.value = tab.url;
  input.focus();
  input.select();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const link = input.value.trim();
  if (!parseSpotifyLink(link)) {
    showStatus(chrome.i18n.getMessage('errorNotSpotify'), true);
    return;
  }
  submit.disabled = true;
  showStatus(chrome.i18n.getMessage('popupLoading'));
  const response = await chrome.runtime.sendMessage({ type: 'open-in-ytmusic', link });
  submit.disabled = false;
  if (!response?.ok) {
    showStatus(response?.error ?? chrome.i18n.getMessage('errorGeneric'), true);
    return;
  }
  // Opening the tab usually closes the popup already; this covers the other cases.
  window.close();
});
