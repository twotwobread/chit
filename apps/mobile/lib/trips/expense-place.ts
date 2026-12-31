function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, '');
}

export function resemblesReceiptPlace(place: { name: string; address: string }, name: string, address: string) {
  const candidate = normalize(name);
  const location = normalize(address);
  return Boolean(
    (candidate && candidate === normalize(place.name)) || (location && location === normalize(place.address)),
  );
}

export async function bookmarkExpensePlace<T>(
  tripId: string,
  googlePlaceId: string,
  create: (tripId: string, request: { googlePlaceId: string }) => Promise<{ bookmark: { place: T } }>,
) {
  const { bookmark } = await create(tripId, { googlePlaceId });
  return bookmark.place;
}

export function receiptPlaceQuery(name: string, address: string) {
  const characters = [...[name.trim(), address.trim()].filter(Boolean).join(' ')];
  return characters.length < 2 ? '' : characters.slice(0, 120).join('');
}

export function usesTripExpenseEndpoint(mode: 'today' | 'settlement', itemId: string | null, placeId: string | null) {
  return mode === 'settlement' || (!itemId && !placeId);
}

export function receiptPlaceActions<Result, Place>(
  tripId: string,
  dayId: string | undefined,
  name: string,
  address: string,
  client: {
    search: (trip: string, day: string, query: string, limit: number) => Promise<{ results: Result[] }>;
    bookmark: (trip: string, request: { googlePlaceId: string }) => Promise<{ bookmark: { place: Place } }>;
  },
) {
  const query = receiptPlaceQuery(name, address);
  return {
    query,
    search: async () => (dayId && query ? (await client.search(tripId, dayId, query, 5)).results : []),
    bookmark: (googlePlaceId: string) => bookmarkExpensePlace(tripId, googlePlaceId, client.bookmark),
  };
}
