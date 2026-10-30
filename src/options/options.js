// Settings page: the user's own Google OAuth client ID, kept in this browser's local storage.

import { isValidClientId } from '../lib/youtube-api.js';

const t = (key, substitutions) => chrome.i18n.getMessage(key, substitutions);
const form = document.getElementById('form');
const input = document.getElementById('client-id');
const redirectEl = document.getElementById('redirect-uri');
const statusEl = document.getElementById('status');
const buttons = [...document.querySelectorAll('button')];

for (const element of document.querySelectorAll('[data-i18n]')) {
  element.textContent = t(element.dataset.i18n);
}
for (const element of document.querySelectorAll('[data-i18n-alt]')) {
  element.alt = t(element.dataset.i18nAlt);
}

function showStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = `status ${kind}`;
}

async function busy(run) {
  for (const button of buttons) button.disabled = true;
  try {
    await run();
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

const { clientId, redirectUri } = await chrome.runtime.sendMessage({ type: 'youtube-status' });
input.value = clientId ?? '';
redirectEl.textContent = redirectUri;
document.getElementById('mock-uri').textContent = redirectUri;
// The tutorial starts open until a client ID is saved.
document.getElementById('tutorial').open = !clientId;

document.getElementById('copy').addEventListener('click', async (event) => {
  await navigator.clipboard.writeText(redirectUri);
  event.target.textContent = t('settingsCopied');
  setTimeout(() => (event.target.textContent = t('settingsCopy')), 1500);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const value = input.value.trim();
  if (!value) {
    await chrome.storage.local.remove('googleClientId');
    showStatus(t('settingsRemoved'), 'ok');
    return;
  }
  if (!isValidClientId(value)) {
    showStatus(t('settingsInvalid'), 'error');
    return;
  }
  await chrome.storage.local.set({ googleClientId: value });
  input.value = value;
  showStatus(t('settingsSaved'), 'ok');
});

document.getElementById('test').addEventListener('click', () =>
  busy(async () => {
    const saved = (await chrome.storage.local.get('googleClientId')).googleClientId;
    if (!saved) {
      showStatus(t('saveSetupNeeded'), 'error');
      return;
    }
    showStatus(t('settingsTesting'));
    const response = await chrome.runtime.sendMessage({ type: 'youtube-test' });
    if (response?.ok) showStatus(t('settingsTestOk', [response.channel ?? '?']), 'ok');
    else showStatus(t('settingsTestFailed'), 'error');
  }),
);

document.getElementById('sign-out').addEventListener('click', () =>
  busy(async () => {
    await chrome.runtime.sendMessage({ type: 'youtube-sign-out' });
    showStatus(t('settingsSignedOut'), 'ok');
  }),
);
