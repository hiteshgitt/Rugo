/**
 * Local business search through Google Places API (New), Text Search. Google's terms: show "Google" attribution
 * with the results, and store nothing but place IDs.
 */
export interface PlaceResult {
  placeId: string;
  name: string;
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  address: string | null;
  phone: string | null;
  mapsUrl: string | null;
}

const FIELDS = [
  'places.id',
  'places.displayName',
  'places.rating',
  'places.userRatingCount',
  'places.currentOpeningHours.openNow',
  'places.shortFormattedAddress',
  'places.nationalPhoneNumber',
  'places.googleMapsUri',
].join(',');

interface ApiPlace {
  id?: string;
  displayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean };
  shortFormattedAddress?: string;
  nationalPhoneNumber?: string;
  googleMapsUri?: string;
}

export function createPlacesSearch({ apiKey, fetch: fetchFn = fetch }: { apiKey: string; fetch?: typeof fetch }) {
  if (!apiKey) throw new Error('GOOGLE_MAPS_API_KEY is required');
  /** `near`: rough caller position; results are ranked around it (3 km bias). */
  return async (
    query: string,
    signal?: AbortSignal,
    near?: { lat: number; lng: number } | null,
  ): Promise<PlaceResult[]> => {
    const response = await fetchFn('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      ...(signal ? { signal } : {}),
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify({
        textQuery: query.slice(0, 200),
        languageCode: 'en',
        regionCode: 'IN',
        maxResultCount: 5,
        ...(near
          ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 3000 } } }
          : {}),
      }),
    });
    if (!response.ok) throw new Error(`Places returned ${response.status}`);
    const body = (await response.json()) as { places?: ApiPlace[] };
    return (body.places ?? [])
      .filter((p): p is ApiPlace & { id: string } => Boolean(p.id && p.displayName?.text))
      .map((p) => ({
        placeId: p.id,
        name: p.displayName?.text ?? '',
        rating: p.rating ?? null,
        ratingCount: p.userRatingCount ?? null,
        openNow: p.currentOpeningHours?.openNow ?? null,
        address: p.shortFormattedAddress ?? null,
        phone: p.nationalPhoneNumber ?? null,
        mapsUrl: p.googleMapsUri ?? null,
      }));
  };
}
export type PlacesSearch = ReturnType<typeof createPlacesSearch>;
