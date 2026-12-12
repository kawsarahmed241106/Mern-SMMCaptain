// Turns an admin-entered video link into something the page can embed.
// Returns { kind: 'youtube', src } | { kind: 'video', src } | null.
export function resolveVideo(value, { httpsOnly = false } = {}) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (httpsOnly ? url.protocol !== 'https:' : !['http:', 'https:'].includes(url.protocol)) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  let youtubeId = null;
  if (host === 'youtu.be') youtubeId = url.pathname.split('/').filter(Boolean)[0];
  else if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    youtubeId = url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1];
  }
  if (youtubeId && /^[\w-]{11}$/.test(youtubeId)) {
    return { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${youtubeId}` };
  }
  if (/\.(?:mp4|webm|ogg)$/i.test(url.pathname)) return { kind: 'video', src: url.href };
  return null;
}
