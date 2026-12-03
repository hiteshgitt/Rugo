import { describe, expect, it } from 'vitest';
import { createPlaceDetails, createPlacesSearch } from './places';

const respond = (body: unknown, status = 200) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, search: createPlacesSearch({ apiKey: 'test-key-test-key-0000', fetch: fetchFn }) };
};

describe('Google Places search', () => {
  it('asks for only the fields shown and maps the answer', async () => {
    const { calls, search } = respond({
      places: [
        {
          id: 'p1',
          displayName: { text: 'Cool Co' },
          rating: 4.8,
          userRatingCount: 120,
          currentOpeningHours: { openNow: true },
          shortFormattedAddress: 'Baner, Pune',
          nationalPhoneNumber: '020 1234 5678',
          googleMapsUri: 'https://maps.google.com/?cid=1',
        },
        { displayName: { text: 'No id' } },
      ],
    });
    expect(await search('AC repair near Baner')).toEqual([
      {
        placeId: 'p1',
        name: 'Cool Co',
        rating: 4.8,
        ratingCount: 120,
        openNow: true,
        address: 'Baner, Pune',
        phone: '020 1234 5678',
        mapsUrl: 'https://maps.google.com/?cid=1',
      },
    ]);
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers['X-Goog-FieldMask']).toContain('places.id');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ regionCode: 'IN', maxResultCount: 5 });
  });

  it('ranks results around the caller when a rough position is given', async () => {
    const { calls, search } = respond({});
    await search('kirana near me', undefined, { lat: 18.56, lng: 73.79 });
    await search('kirana in Aundh');
    expect(JSON.parse(String(calls[0]?.init.body)).locationBias).toEqual({
      circle: { center: { latitude: 18.56, longitude: 73.79 }, radius: 3000 },
    });
    expect(JSON.parse(String(calls[1]?.init.body)).locationBias).toBeUndefined();
  });

  it('returns nothing when nothing is found and fails on an API error', async () => {
    expect(await respond({}).search('x')).toEqual([]);
    await expect(respond({}, 403).search('x')).rejects.toThrow('403');
  });
});

describe('Google Place Details', () => {
  it("maps Google's review summary with its disclosure, and refuses odd place IDs", async () => {
    const calls: string[] = [];
    const details = createPlaceDetails({
      apiKey: 'test-key-test-key-0000',
      fetch: (async (url: string) => {
        calls.push(url);
        return new Response(
          JSON.stringify({
            reviewSummary: {
              text: { text: 'Guests praise the staff.' },
              disclosureText: { text: 'Summarized with Gemini' },
              flagContentUri: 'https://www.google.com/local/content/rap/report?x',
              reviewsUri: 'https://www.google.com/maps/place/x',
            },
          }),
        );
      }) as unknown as typeof fetch,
    });
    expect(await details.reviews('ChIJabc-123')).toEqual({
      summary: {
        text: 'Guests praise the staff.',
        disclosure: 'Summarized with Gemini',
        flagUrl: 'https://www.google.com/local/content/rap/report?x',
      },
      reviews: [],
      reviewsUrl: 'https://www.google.com/maps/place/x',
    });
    expect(calls[0]).toBe('https://places.googleapis.com/v1/places/ChIJabc-123?languageCode=en');
    await expect(details.reviews('../secrets')).rejects.toThrow('Bad place ID');
  });
});
