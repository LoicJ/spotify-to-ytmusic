# Spotify to YouTube Music

Chrome extension that opens Spotify, Deezer and Apple Music songs, albums and playlists in YouTube Music.

## What it does

- **Right-click a Spotify, Deezer or Apple Music link** anywhere → "Open link in YouTube Music".
- **On an `open.spotify.com`, `deezer.com` or `music.apple.com` song, album or playlist page** → a "Play on YouTube Music" button, bottom right (also in the right-click menu).
- **Extension popup** → paste a link, or use the current tab when it is a Spotify, Deezer or Apple Music page.

Supported links:

- Spotify: `open.spotify.com/track/…`, `/album/…` and `/playlist/…` (with `intl-xx/` and `?si=`), `spotify:track:…` style URIs, `spotify.link/…` and `spoti.fi/…`.
- Deezer: `deezer.com/track/…`, `/album/…` and `/playlist/…` (with or without `fr/`), and share links `link.deezer.com/…`, `deezer.page.link/…`, `dzr.page.link/…`.
- Apple Music: `music.apple.com/xx/song/…`, `/album/…` (with `?i=…` for a song of the album) and `/playlist/…`, old `itunes.apple.com` links and `apple.co/…` short links.

**Playlists** open a page of the extension that lists the songs. Each "Play" button opens the song in YouTube Music, always in the same tab.
Spotify shares the first 100 songs of a playlist at most; Deezer playlists are read up to 500 songs; Apple Music playlists as far as their public page goes (100 songs checked). The page says so when some are missing. Only public playlists can be read.

**Save a playlist to YouTube Music**: the playlist page has a "Save to YouTube Music" button. It finds each song with a YouTube Music search in a small separate window, then creates a private playlist in your library with the YouTube Data API v3. Songs not found are listed at the end.

## YouTube setup (once, to save playlists)

Saving needs your own Google OAuth client. Its ID is stored in the browser (`chrome.storage.local`), never in this repo.

1. Open the extension settings (popup → Settings, or the playlist page when it asks).
2. Follow the tutorial on that page (6 steps with screenshots): Google Cloud project, YouTube Data API v3, Google Auth Platform with an External audience and your account as a test user, then an OAuth client of type **Web application**.
3. As the authorized redirect URI, use the one shown on the settings page (`https://<extension-id>.chromiumapp.org/`). The unpacked extension ID depends on the folder path: if you move the folder, add the new URI.
4. Paste the client ID, save, then **Test sign-in**.

Quota: 10,000 units a day. Each song added costs 50 units, so a 100-song playlist uses about 5,000.

## How the match works

1. Read title, artists and duration (song) or year (album): for Spotify from the public page or its embed player page, for Deezer from its public API, for Apple Music from the public iTunes lookup API (songs, albums) or the public playlist page. No key needed.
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

- Play the next song automatically on the playlist page.
