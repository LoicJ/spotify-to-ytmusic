# Spotify to YouTube Music

Chrome extension that opens Spotify songs, albums and playlists in YouTube Music.

## What it does

- **Right-click a Spotify link** anywhere → "Open link in YouTube Music".
- **On an `open.spotify.com` song, album or playlist page** → a "Play on YouTube Music" button, bottom right (also in the right-click menu).
- **Extension popup** → paste a link, or use the current tab when it is a Spotify page.

Supported links: `open.spotify.com/track/…`, `/album/…` and `/playlist/…` (with `intl-xx/` and `?si=`), `spotify:track:…` style URIs, `spotify.link/…` and `spoti.fi/…`.

**Playlists** open a page of the extension that lists the songs. Each "Play" button opens the song in YouTube Music, always in the same tab.
Spotify shares the first 100 songs of a playlist at most; the page says so when some are missing.

## How the match works

1. Read title, artists and duration (song) or year (album) from the public Spotify page, or from its embed player page. No Spotify API key needed.
2. Open a YouTube Music search (`artist + title`) in a new tab.
3. On that page, read the visible results, including each result's type (song, official video, user upload).
4. Score each result on title, artists, version words (remix, live, radio edit, deluxe…) and type or year, then open the best song or album.
5. If no result is close enough, stay on the search page and show a short notice.

No API key and no direct call to YouTube Music's servers: the extension only reads the page you see.
Searches you make yourself on YouTube Music are left alone. A song found once opens directly next time (cache for the browser session).

## Install (developer mode)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder.
3. After a code change, click the reload icon on the extension card.

## Develop

```bash
npm test                                    # unit tests (Node 20+, no dependencies)
node scripts/try.mjs <spotify link>...      # live check of the Spotify side (track and search URL)
npm run icons                               # redraw the icons
npm run zip                                 # package for the Chrome Web Store
```

## Limits

- Reading the search page depends on YouTube Music's page structure, which can change. The search page stays usable when it does.
- YouTube Music's internal search API answers 403 to extension requests, and the Odesli (song.link) public API is closed. Hence the page reading.

## Next

- Playlists: play the next song automatically, or build a YouTube Music queue.
- Optional YouTube Data API v3 (free key) for a direct match without the search page.
