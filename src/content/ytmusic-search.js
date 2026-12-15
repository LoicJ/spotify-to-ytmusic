// Runs on YouTube Music search pages. When the extension opened this tab for a
// Spotify, Deezer or Apple Music song or album, it reads the visible results, asks the service worker for the best
// match and opens it. Searches made by hand are left alone.

(async () => {
  const MAX_WAIT_MS = 10000;
  const POLL_MS = 250;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const send = (message) => chrome.runtime.sendMessage(message);

  let { pending } = (await send({ type: 'get-pending' })) ?? {};
  if (!pending) {
    // The tab can load before the service worker has stored the request.
    await sleep(800);
    ({ pending } = (await send({ type: 'get-pending' })) ?? {});
  }
  if (!pending) return;

  /** Asks the page-context script (ytmusic-types.js) for each result's type. */
  function readVideoTypes() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({}), 500);
      document.addEventListener(
        'stym:video-types',
        (event) => {
          clearTimeout(timer);
          try {
            resolve(JSON.parse(event.detail));
          } catch {
            resolve({});
          }
        },
        { once: true },
      );
      document.dispatchEvent(new CustomEvent('stym:request-video-types'));
    });
  }

  /** Reads each result row as plain data; parsing and scoring happen in the service worker. */
  function collectRows(videoTypes) {
    const rows = [];
    for (const el of document.querySelectorAll('ytmusic-responsive-list-item-renderer, ytmusic-card-shelf-renderer')) {
      const isCard = el.tagName === 'YTMUSIC-CARD-SHELF-RENDERER';
      const titleEl = el.querySelector('.title');
      const secondary = el.querySelector(isCard ? '.subtitle' : '.secondary-flex-columns');
      const titleLink = (isCard ? el : titleEl)?.querySelector('a[href*="watch?v="]');
      const titleHref = titleLink?.getAttribute('href') ?? '';
      rows.push({
        title: titleEl?.textContent.trim() ?? '',
        titleHref,
        // First link of the row: album rows link to browse/MPRE… there, not from their title.
        href: el.querySelector('a[href]')?.getAttribute('href') ?? '',
        videoType: videoTypes[titleHref.match(/[?&]v=([\w-]{11})/)?.[1]] ?? null,
        links: [...(secondary?.querySelectorAll('a[href]') ?? [])].map((a) => ({
          href: a.getAttribute('href'),
          text: a.textContent.trim(),
        })),
        subtitle: secondary?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      });
    }
    return rows;
  }

  /** Waits until results are on screen and their count stops changing. */
  async function waitForRows() {
    let previous = -1;
    for (let waited = 0; waited < MAX_WAIT_MS; waited += POLL_MS) {
      const count = document.querySelectorAll('ytmusic-responsive-list-item-renderer').length;
      if (count > 0 && count === previous) break;
      previous = count;
      await sleep(POLL_MS);
    }
    return collectRows(await readVideoTypes());
  }

  function showNotice(text) {
    const notice = document.createElement('div');
    notice.className = 'stym-notice';
    notice.setAttribute('role', 'status');
    notice.textContent = text;
    document.body.append(notice);
    setTimeout(() => notice.remove(), 6000);
  }

  const { target, silent } = (await send({ type: 'pick-match', rows: await waitForRows() })) ?? {};
  // Silent: the search was made to save a playlist, nothing to open here.
  if (silent) return;
  if (!target) {
    showNotice(chrome.i18n.getMessage('searchNoMatch'));
    return;
  }
  // Clicking the result keeps YouTube Music's in-app navigation; the URL is the fallback.
  const id = encodeURIComponent(target.id);
  const link =
    target.kind === 'album'
      ? document.querySelector(`a[href="browse/${target.id}"]`)
      : [...document.querySelectorAll(`a[href*="watch?v=${target.id}"]`)].find((a) => a.textContent.trim());
  if (link) link.click();
  else location.assign(target.kind === 'album' ? `/browse/${id}` : `/watch?v=${id}`);
})();
