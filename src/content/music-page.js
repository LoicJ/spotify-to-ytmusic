// Shows a "Play on YouTube Music" button on Spotify, Deezer and Apple Music song, album and
// playlist pages. These sites are single-page apps, so the URL is checked again whenever it changes.

(() => {
  const BUTTON_ID = 'stym-open-button';
  const SITES = {
    'open.spotify.com': { site: 'spotify', path: /^\/(?:intl-[a-z-]+\/)?(?:track|album|playlist)\/[A-Za-z0-9]{22}/ },
    'www.deezer.com': { site: 'deezer', path: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:track|album|playlist)\/\d+/ },
    'music.apple.com': { site: 'apple', path: /^\/[a-z]{2}\/(?:song|album|playlist)\/(?:[^/]+\/)?(?:\d+|pl\.[\w-]+)/ },
  };
  const { site, path: TRACK_PATH } = SITES[location.hostname] ?? {};
  if (!TRACK_PATH) return;

  function createButton() {
    const button = document.createElement('button');
    button.id = BUTTON_ID;
    button.dataset.site = site;
    button.type = 'button';
    button.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
    const label = document.createElement('span');
    label.textContent = chrome.i18n.getMessage('pageButton');
    button.append(label);
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      label.textContent = chrome.i18n.getMessage('pageButtonLoading');
      try {
        const response = await chrome.runtime.sendMessage({ type: 'open-in-ytmusic', link: location.href });
        if (!response?.ok) button.title = response?.error ?? '';
      } finally {
        button.disabled = false;
        label.textContent = chrome.i18n.getMessage('pageButton');
      }
    });
    return button;
  }

  function update() {
    const existing = document.getElementById(BUTTON_ID);
    const onTrack = TRACK_PATH.test(location.pathname);
    if (onTrack && !existing) document.body.append(createButton());
    if (!onTrack && existing) existing.remove();
  }

  update();
  setInterval(update, 500);
})();
