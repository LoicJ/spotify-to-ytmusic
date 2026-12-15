// Live check of the Spotify, Deezer and Apple Music side: node scripts/try.mjs <link>...
// Prints the track or album read from the link and the YouTube Music search the extension opens.
import { fetchPlaylist, prepareLink } from '../src/lib/resolve.js';

for (const link of process.argv.slice(2)) {
  try {
    const prepared = await prepareLink(link);
    if (prepared.type === 'playlist') {
      const { title, tracks, totalTracks } = await fetchPlaylist(prepared.source, prepared.id);
      console.log(`[${prepared.source} playlist] ${title}: ${tracks.length} of ${totalTracks} songs`);
      for (const track of tracks.slice(0, 3)) console.log(`  ${track.artists.join(', ')} — ${track.title}`);
      continue;
    }
    const { source, type, item, searchUrl } = prepared;
    console.log(`[${source} ${type}] ${item.artists.join(', ')} — ${item.title}\n  ${searchUrl}`);
  } catch (error) {
    console.log(`${link}\n  ✖ ${error.message}`);
  }
}
