import { describe, expect, it } from 'vitest';
import { createWebPrices, WebSearchUnavailable } from './web-prices';

const gemini = (text: string, chunks: { uri: string; title: string }[], status = 200) =>
  (async () =>
    new Response(
      JSON.stringify({
        candidates: [
          {
            content: { parts: [{ text }] },
            groundingMetadata: {
              webSearchQueries: ['voltas 1.5 ton ac price'],
              groundingChunks: chunks.map((web) => ({ web })),
            },
          },
        ],
      }),
      { status },
    )) as unknown as typeof fetch;

describe('online prices', () => {
  it('keeps only offers from sites Google Search returned, cheapest first, linked to that page', async () => {
    const text = `Here you go: {"offers":[
      {"seller":"croma.com","title":"Voltas 1.5 Ton","price_inr":36490,"note":""},
      {"seller":"www.amazon.in","title":"Voltas 1.5 Ton 3 Star","price_inr":"₹33,990","note":"Free delivery"},
      {"seller":"madeup.example","title":"x","price_inr":100,"note":""},
      {"seller":"amazon.in","title":"bad","price_inr":-5,"note":""}]}`;
    const search = createWebPrices({
      apiKey: 'k',
      fetch: gemini(text, [
        { uri: 'https://vertexaisearch.cloud.google.com/a', title: 'amazon.in' },
        { uri: 'https://vertexaisearch.cloud.google.com/b', title: 'croma.com' },
      ]),
    });
    const found = await search('Voltas 1.5 ton AC');
    expect(found.offers).toEqual([
      {
        seller: 'amazon.in',
        title: 'Voltas 1.5 Ton 3 Star',
        priceInr: 33990,
        url: 'https://vertexaisearch.cloud.google.com/a',
        note: 'Free delivery',
      },
      {
        seller: 'croma.com',
        title: 'Voltas 1.5 Ton',
        priceInr: 36490,
        url: 'https://vertexaisearch.cloud.google.com/b',
        note: null,
      },
    ]);
    expect(found.searches).toEqual(['voltas 1.5 ton ac price']);
  });

  it('says plainly when search is not available, and copes with a reply that is not JSON', async () => {
    await expect(createWebPrices({ apiKey: 'k', fetch: gemini('', [], 429) })('x')).rejects.toBeInstanceOf(
      WebSearchUnavailable,
    );
    expect((await createWebPrices({ apiKey: 'k', fetch: gemini('Sorry, no idea', []) })('x')).offers).toEqual([]);
  });
});
