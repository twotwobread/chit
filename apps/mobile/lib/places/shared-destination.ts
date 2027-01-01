// Read only the shared payload. Short links never trigger a network lookup.
export function parseSharedDestination(text: string, title?: string | null) {
  const link = text.match(/https?:\/\/[^\s]+/i)?.[0] ?? '';
  try {
    const url = new URL(link);
    const google =
      /^(?:www\.|maps\.)?google\.(?:com|co\.kr|co\.jp)$/.test(url.hostname) &&
      (url.pathname.startsWith('/maps') || url.hostname.startsWith('maps.'));
    const known =
      google ||
      ['maps.app.goo.gl', 'naver.me', 'map.naver.com', 'kko.to', 'place.map.kakao.com', 'maps.apple.com'].includes(
        url.hostname,
      );
    if (url.protocol !== 'https:' || !known || url.username || url.password) return { link, name: '' };
    const pathName = google && url.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
    const label =
      title ||
      text
        .replace(link, '')
        .replace(/^\[(네이버|카카오)\s*지도\]/, '')
        .trim()
        .split('\n')[0];
    const name =
      (pathName
        ? decodeURIComponent(pathName.replace(/\+/g, ' '))
        : google || url.hostname === 'maps.apple.com'
          ? url.searchParams.get('query') || url.searchParams.get('q')
          : null) || label;
    return { link, name: name.trim().slice(0, 120) };
  } catch {
    return { link, name: '' };
  }
}
