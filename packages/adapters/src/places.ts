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
  /** Straight-line distance from the caller, when their position is known. */
  distanceKm?: number | null;
}

/** Kilometres between two points (haversine), to one decimal. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(12_742 * Math.asin(Math.sqrt(h)) * 10) / 10;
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
  'places.location',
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
  location?: { latitude?: number; longitude?: number };
}

export function createPlacesSearch({ apiKey, fetch: fetchFn = fetch }: { apiKey: string; fetch?: typeof fetch }) {
  if (!apiKey) throw new Error('GOOGLE_MAPS_API_KEY is required');
  /**
   * `near`: rough caller position. Results are ranked around it (3 km bias); with `nearOnly` ("near me") they must
   * be within about 5 km, widening to the bias if nothing is that close.
   */
  const search = async (
    query: string,
    signal: AbortSignal | undefined,
    near: { lat: number; lng: number } | null | undefined,
    restrict: boolean,
  ): Promise<ApiPlace[]> => {
    const where = !near
      ? {}
      : restrict
        ? {
            locationRestriction: {
              rectangle: {
                low: { latitude: near.lat - 0.045, longitude: near.lng - 0.047 },
                high: { latitude: near.lat + 0.045, longitude: near.lng + 0.047 },
              },
            },
          }
        : { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 3000 } } };
    const response = await fetchFn('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      ...(signal ? { signal } : {}),
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify({
        textQuery: query.slice(0, 200),
        languageCode: 'en',
        regionCode: 'IN',
        maxResultCount: 5,
        ...where,
      }),
    });
    if (!response.ok) throw new Error(`Places returned ${response.status}`);
    return ((await response.json()) as { places?: ApiPlace[] }).places ?? [];
  };
  return async (
    query: string,
    signal?: AbortSignal,
    near?: { lat: number; lng: number } | null,
    nearOnly = false,
  ): Promise<PlaceResult[]> => {
    let found = await search(query, signal, near, Boolean(near && nearOnly));
    if (!found.length && near && nearOnly) found = await search(query, signal, near, false);
    return found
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
        distanceKm:
          near && p.location?.latitude !== undefined && p.location.longitude !== undefined
            ? distanceKm(near, { lat: p.location.latitude, lng: p.location.longitude })
            : null,
      }));
  };
}
export type PlacesSearch = ReturnType<typeof createPlacesSearch>;

/** What people say about a place: Google's own review summary where it has one, and up to 3 recent reviews. */
export interface PlaceReviews {
  summary: { text: string; disclosure: string; flagUrl: string | null } | null;
  reviews: { rating: number | null; text: string; author: string | null; when: string | null }[];
  reviewsUrl: string | null;
}
export interface PlaceContact {
  name: string;
  phone: string | null;
  address: string | null;
  mapsUrl: string | null;
}

interface ApiDetails {
  displayName?: { text?: string };
  nationalPhoneNumber?: string;
  shortFormattedAddress?: string;
  googleMapsUri?: string;
  reviewSummary?: {
    text?: { text?: string };
    disclosureText?: { text?: string };
    flagContentUri?: string;
    reviewsUri?: string;
  };
  reviews?: {
    rating?: number;
    text?: { text?: string };
    authorAttribution?: { displayName?: string };
    relativePublishTimeDescription?: string;
  }[];
}

/** Place Details for one place ID: its reviews, or its contact details for staff. */
export function createPlaceDetails({ apiKey, fetch: fetchFn = fetch }: { apiKey: string; fetch?: typeof fetch }) {
  if (!apiKey) throw new Error('GOOGLE_MAPS_API_KEY is required');
  const get = async (placeId: string, fields: string, signal?: AbortSignal): Promise<ApiDetails> => {
    if (!/^[\w-]{1,300}$/.test(placeId)) throw new Error('Bad place ID');
    const response = await fetchFn(`https://places.googleapis.com/v1/places/${placeId}?languageCode=en`, {
      ...(signal ? { signal } : {}),
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fields },
    });
    if (!response.ok) throw new Error(`Places returned ${response.status}`);
    return (await response.json()) as ApiDetails;
  };
  return {
    async reviews(placeId: string, signal?: AbortSignal): Promise<PlaceReviews> {
      const d = await get(placeId, 'reviewSummary,reviews,googleMapsUri', signal);
      const text = d.reviewSummary?.text?.text?.trim();
      return {
        summary: text
          ? {
              text: text.slice(0, 1200),
              disclosure: d.reviewSummary?.disclosureText?.text ?? 'Summarized with Gemini',
              flagUrl: d.reviewSummary?.flagContentUri ?? null,
            }
          : null,
        reviews: (d.reviews ?? [])
          .filter((r) => r.text?.text)
          .slice(0, 3)
          .map((r) => ({
            rating: r.rating ?? null,
            text: (r.text?.text ?? '').slice(0, 400),
            author: r.authorAttribution?.displayName ?? null,
            when: r.relativePublishTimeDescription ?? null,
          })),
        reviewsUrl: d.reviewSummary?.reviewsUri ?? d.googleMapsUri ?? null,
      };
    },
    async contact(placeId: string, signal?: AbortSignal): Promise<PlaceContact> {
      const d = await get(placeId, 'displayName,nationalPhoneNumber,shortFormattedAddress,googleMapsUri', signal);
      return {
        name: d.displayName?.text ?? 'Unknown place',
        phone: d.nationalPhoneNumber ?? null,
        address: d.shortFormattedAddress ?? null,
        mapsUrl: d.googleMapsUri ?? null,
      };
    },
  };
}
export type PlaceDetails = ReturnType<typeof createPlaceDetails>;
