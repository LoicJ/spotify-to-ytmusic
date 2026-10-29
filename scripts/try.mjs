// Live check of the Spotify side: node scripts/try.mjs <spotify link>...
// Prints the track or album read from Spotify and the YouTube Music search the extension opens.
import { prepareSpotifyLink } from '../src/lib/resolve.js';

for (const link of process.argv.slice(2)) {
  try {
    const { type, item, searchUrl } = await prepareSpotifyLink(link);
    console.log(`[${type}] ${item.artists.join(', ')} — ${item.title}\n  ${searchUrl}`);
  } catch (error) {
    console.log(`${link}\n  ✖ ${error.message}`);
  }
}
