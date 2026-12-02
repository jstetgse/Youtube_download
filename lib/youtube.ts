export function videoId(input: string) {
  try {
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    const id = url.hostname === 'youtu.be' ? url.pathname.match(/^\/([^/]+)\/?$/)?.[1]
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)
        ? url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/shorts\/([^/]+)\/?$/)?.[1]
        : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function youtube(id: string, key: string) {
  const params = new URLSearchParams({ part: 'snippet,contentDetails,status', id, key });
  const response = await fetch('https://www.googleapis.com/youtube/v3/videos?' + params, {
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('youtube_upstream');
  const data = await response.json();
  const video = data.items?.[0];
  if (!video) return null;
  const duration = video.contentDetails.duration.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  const seconds = duration ? Number(duration[1] ?? 0) * 86400 + Number(duration[2] ?? 0) * 3600 +
    Number(duration[3] ?? 0) * 60 + Number(duration[4] ?? 0) : null;
  return {
    id, title: video.snippet.title as string, channel: video.snippet.channelTitle as string,
    thumbnail: (video.snippet.thumbnails.high ?? video.snippet.thumbnails.default)?.url as string | undefined,
    seconds, embeddable: Boolean(video.status.embeddable),
  };
}
