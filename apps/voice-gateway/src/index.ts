import { createPlaceDetails, createPlacesSearch, createWebPrices, openGeminiLive } from '@rugo/adapters';
import { createLogger, parseGatewayEnv } from '@rugo/config';
import {
  createBasketComparer,
  createBusinessCalls,
  createLiveConversations,
  createPriceComparer,
  createPriceService,
} from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { createScriptAudio } from './script-audio';
import { createGateway } from './server';

const env = parseGatewayEnv(process.env);
const log = createLogger('voice-gateway', env.LOG_LEVEL);
const { db, pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'), 4);

const uow = createUnitOfWork(db);
// Online prices: Tavily search + Gemini reading the results, both on free tiers. Without a Tavily key Rugo says it
// cannot check online prices and offers to ask shops nearby.
const priceBook = createPriceService(uow);
const webPrices = createWebPrices({ apiKey: env.GEMINI_API_KEY, searchKey: env.TAVILY_API_KEY });
const comparePrices = createPriceComparer(priceBook, webPrices);
const compareBasket = createBasketComparer(priceBook, webPrices);

const server = createGateway({
  live: createLiveConversations(uow),
  comparePrices,
  compareBasket,
  businessCalls: createBusinessCalls(uow),
  openBusiness: (mode, handlers, options) =>
    openGeminiLive({ apiKey: env.GEMINI_API_KEY, mode, handlers, context: options.context }),
  findStays: (place: string, maxInr: number) => webPrices.stays(place, maxInr, AbortSignal.timeout(45_000)),
  open: (mode, handlers, options) =>
    openGeminiLive({
      apiKey: env.GEMINI_API_KEY,
      mode,
      handlers,
      ...(options?.context ? { context: options.context } : {}),
    }),
  scriptAudio: createScriptAudio(env.GEMINI_API_KEY, env.SCRIPT_AUDIO_DIR, (m) => log.warn(m)),
  origin: new URL(env.APP_URL).origin,
  ticketSecret: env.VOICE_GATEWAY_SECRET,
  exotelSecret: env.EXOTEL_STREAM_SECRET,
  maxCalls: env.VOICE_MAX_CALLS,
  ...(env.GOOGLE_MAPS_API_KEY
    ? {
        placeReviews: (placeId: string) =>
          createPlaceDetails({ apiKey: env.GOOGLE_MAPS_API_KEY ?? '' }).reviews(placeId, AbortSignal.timeout(8_000)),
      }
    : {}),
  ...(env.GOOGLE_MAPS_API_KEY
    ? {
        searchPlaces: (q: string, near?: { lat: number; lng: number } | null, nearOnly?: boolean) =>
          createPlacesSearch({ apiKey: env.GOOGLE_MAPS_API_KEY ?? '' })(q, AbortSignal.timeout(8_000), near, nearOnly),
      }
    : {}),
  log: (level, message, detail) => log[level](detail ?? {}, message),
});

server.listen(env.PORT, () =>
  log.info({ port: env.PORT, phoneRouteOn: Boolean(env.EXOTEL_STREAM_SECRET) }, 'voice gateway listening'),
);
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    server.close();
    void pool.end();
  });
