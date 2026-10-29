// Runs in the YouTube Music page's own context (world MAIN), where each result row
// carries its data. On request, it reports the type of each result
// (MUSIC_VIDEO_TYPE_ATV = song, OMV = official video, UGC = user upload).
// It reads nothing else and sends nothing outside the page.

document.addEventListener('stym:request-video-types', () => {
  const types = {};
  for (const el of document.querySelectorAll('ytmusic-responsive-list-item-renderer')) {
    const endpoint = el.data?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint;
    const type = endpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
    if (endpoint?.videoId && typeof type === 'string') types[endpoint.videoId] = type;
  }
  document.dispatchEvent(new CustomEvent('stym:video-types', { detail: JSON.stringify(types) }));
});
