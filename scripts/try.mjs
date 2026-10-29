// Live check of the Spotify side: node scripts/try.mjs <spotify link>...
// Prints the track read from Spotify and the YouTube Music search the extension opens.
import { prepareSpotifyLink } from '../src/lib/resolve.js';

for (const link of process.argv.slice(2)) {
  try {
    const { track, searchUrl } = await prepareSpotifyLink(link);
    console.log(`${track.artists.join(', ')} — ${track.title} (${track.durationSeconds ?? '?'} s)\n  ${searchUrl}`);
  } catch (error) {
    console.log(`${link}\n  ✖ ${error.message}`);
  }
}
