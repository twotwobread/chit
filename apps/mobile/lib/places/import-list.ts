export type PlaceHint = { name: string; id?: string };

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ',') {
      row.push(cell);
      cell = '';
    } else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('CSV 따옴표가 닫히지 않았어요.');
  row.push(cell);
  rows.push(row);
  return rows;
}

export function mapHint(raw: string, name = ''): PlaceHint {
  const link = new URL(raw.trim());
  if (link.protocol !== 'https:' || !/^(?:(?:www|maps)\.)?google\.(?:com|co\.kr|co\.jp)$/.test(link.hostname))
    throw new Error('Google 지도 장소 링크를 사용해주세요.');
  const id = link.searchParams.get('query_place_id') || undefined;
  const place = link.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
  const label =
    name.trim() ||
    (place
      ? decodeURIComponent(place.replace(/\+/g, ' '))
      : link.searchParams.get('query') || link.searchParams.get('q') || '');
  if (!id && !label) throw new Error('목록 링크 대신 Google Takeout의 저장 목록 CSV를 선택해주세요.');
  return { name: label || id!, id };
}

export function takeoutPlaces(text: string): PlaceHint[] {
  if (text.length > 2_000_000) throw new Error('2MB 이하의 목록을 선택해주세요.');
  const rows = csvRows(text.replace(/^\uFEFF/, ''));
  const header = rows.shift()?.map((x) => x.trim().toLowerCase()) ?? [];
  const title = header.findIndex((x) => ['title', 'name', '이름', '제목'].includes(x)),
    url = header.findIndex((x) => ['url', '링크'].includes(x));
  if (title < 0 || url < 0) throw new Error('Google Takeout 저장 목록의 Title, URL 열이 있는 CSV가 필요해요.');
  const result: PlaceHint[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.some((x) => x.trim())) continue;
    const name = row[title]?.trim(),
      link = row[url]?.trim();
    if (!name && !link) throw new Error('장소명이 없는 항목이 있어요. 파일을 확인해주세요.');
    let hint: PlaceHint;
    try {
      hint = mapHint(link || '', name);
    } catch {
      if (!name) throw new Error('식별할 수 없는 장소가 있어요.');
      hint = { name };
    }
    const key = hint.id || link || hint.name;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(hint);
    }
  }
  if (!result.length) throw new Error('목록이 비어 있어요.');
  if (result.length > 200) throw new Error('한 번에 최대 200곳까지 가져올 수 있어요.');
  return result;
}
