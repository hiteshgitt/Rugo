import { createLogger, parseEnv } from '@rugo/config';
import {
  createGeminiIntakeAgent,
  createGeminiSpeech,
  createFirebasePhoneVerifier,
  createSignInBot,
  createWhatsAppReplies,
  createPlaceDetails,
  createPlacesSearch,
  createPriceReader,
  createWebPrices,
  createScriptedAgent,
  createSignedChannel,
  createSimulatedChannel,
  createSimulatedDiscovery,
  createSimulatedMessages,
} from '@rugo/adapters';
import {
  createAppAuth,
  createCustomerAppService,
  createControlService,
  createConversationService,
  createCustomerService,
  createInsightService,
  createMessagingService,
  createPrivacyService,
  createDiscoveryService,
  createFulfilmentService,
  createRequestService,
  createBasketComparer,
  createPriceService,
  createShoppingLists,
  createShopInbox,
  createTypedQuestions,
  createReadiness,
} from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { createAuth } from './auth';

function build() {
  const env = parseEnv(process.env);
  const log = createLogger('web', env.LOG_LEVEL);
  // Test numbers sign in with a fixed code: fine for a demo with made-up data, never for real customers.
  if (env.APP_TEST_PHONES && !['localhost', '127.0.0.1'].includes(new URL(env.APP_URL).hostname))
    log.warn('APP_TEST_PHONES is set on a public address: remove it before real customers use this deployment');
  const { db, pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'));
  const uow = createUnitOfWork(db);
  const discovery = env.SIMULATION_ENABLED ? createSimulatedDiscovery(true) : null;
  const simulated = env.SIMULATION_ENABLED
    ? {
        channel: createSimulatedChannel(true, `simulated-channel:${env.AUTH_SECRET}`),
        messages: createSimulatedMessages(true, `simulated-messages:${env.AUTH_SECRET}`),
      }
    : null;
  const geminiKey = env.VOICE_TEST_ENABLED ? (env.GEMINI_API_KEY ?? '') : '';
  // Staff-only test of the phone flow in a browser. Same conversation service and guards; Gemini as the agent.
  const voiceTest = env.VOICE_TEST_ENABLED
    ? {
        channel: createSignedChannel('voice-test', `voice-test:${env.AUTH_SECRET}`),
        speech: createGeminiSpeech({ apiKey: geminiKey }),
        conversations: createConversationService(uow, createGeminiIntakeAgent({ apiKey: geminiKey }), 20_000),
      }
    : null;
  // Live voice test: the browser talks to the voice gateway with a one-minute ticket signed by this app.
  const voiceGateway =
    env.VOICE_TEST_ENABLED && env.VOICE_GATEWAY_SECRET
      ? {
          secret: env.VOICE_GATEWAY_SECRET,
          url: env.VOICE_GATEWAY_URL ?? `${env.APP_URL.replace(/^http/, 'ws')}/live`,
        }
      : null;
  // Customer app sign-in. Rugo sends no codes itself: test numbers use a fixed code; every other number sends a
  // code to Rugo's WhatsApp number (free), or, without WhatsApp, signs in with Firebase (paid SMS).
  const whatsapp =
    env.WHATSAPP_NUMBER && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN
      ? {
          number: env.WHATSAPP_NUMBER,
          appSecret: env.WHATSAPP_APP_SECRET,
          verifyToken: env.WHATSAPP_VERIFY_TOKEN,
          replies:
            env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
              ? createWhatsAppReplies({
                  accessToken: env.WHATSAPP_ACCESS_TOKEN,
                  phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
                })
              : null,
        }
      : null;
  const telegramSignIn =
    env.SIGNIN_TELEGRAM_BOT_TOKEN && env.SIGNIN_TELEGRAM_BOT_NAME && env.SIGNIN_TELEGRAM_WEBHOOK_SECRET
      ? {
          botName: env.SIGNIN_TELEGRAM_BOT_NAME,
          secret: env.SIGNIN_TELEGRAM_WEBHOOK_SECRET,
          bot: createSignInBot({ botToken: env.SIGNIN_TELEGRAM_BOT_TOKEN }),
        }
      : null;
  const appAuth = createAppAuth(uow, {
    pepper: `app-sign-in:${env.AUTH_SECRET}`,
    sender: null,
    whatsapp: whatsapp ? { number: whatsapp.number } : null,
    telegram: telegramSignIn ? { botName: telegramSignIn.botName } : null,
    firebase: env.FIREBASE_PROJECT_ID ? createFirebasePhoneVerifier({ projectId: env.FIREBASE_PROJECT_ID }) : null,
    revealCodes: env.SIMULATION_ENABLED,
    ...(env.APP_TEST_PHONES && env.APP_TEST_CODE
      ? { testPhones: { numbers: env.APP_TEST_PHONES.split(',').map((n) => n.trim()), code: env.APP_TEST_CODE } }
      : {}),
  });
  // Google Places details (contact numbers for staff calling a business). Off without a key.
  const placeDetails = env.GOOGLE_MAPS_API_KEY ? createPlaceDetails({ apiKey: env.GOOGLE_MAPS_API_KEY }) : null;
  // Shopping lists in the app: read with Gemini, priced with Tavily + Gemini (free tiers), as on calls.
  const priceBook = createPriceService(uow);
  const reader = env.GEMINI_API_KEY ? createPriceReader({ apiKey: env.GEMINI_API_KEY }) : null;
  const shoppingLists = createShoppingLists(
    createBasketComparer(
      priceBook,
      env.GEMINI_API_KEY ? createWebPrices({ apiKey: env.GEMINI_API_KEY, searchKey: env.TAVILY_API_KEY }) : null,
    ),
    reader ? reader.shoppingList : null,
    uow,
  );
  return {
    shoppingLists,
    placeDetails,
    // Reading bills and price lists uses the gateway's Gemini key (free tier); off without it.
    prices: createPriceService(uow, undefined, reader),
    shopInbox: createShopInbox(uow),
    simulated,
    voiceTest,
    appAuth,
    whatsapp,
    telegramSignIn,
    customerApp: createCustomerAppService(uow),
    readiness: createReadiness(uow, {
      testPhones: Boolean(env.APP_TEST_PHONES),
      simulation: env.SIMULATION_ENABLED,
      shopBotName: Boolean(env.SHOP_TELEGRAM_BOT_NAME),
      placesKey: Boolean(env.GOOGLE_MAPS_API_KEY),
      geminiKey: Boolean(env.GEMINI_API_KEY),
    }),
    // Asking a business by typing in the app: Google Places search to pick it. Off without a key.
    typedQuestions: createTypedQuestions(
      uow,
      env.GOOGLE_MAPS_API_KEY
        ? (() => {
            const search = createPlacesSearch({ apiKey: env.GOOGLE_MAPS_API_KEY });
            return async (query: string, near: { lat: number; lng: number } | null) =>
              (await search(query, AbortSignal.timeout(8_000), near, Boolean(near))).map((p) => ({
                placeId: p.placeId,
                name: p.name,
                address: p.address,
                rating: p.rating,
                openNow: p.openNow,
                mapsUrl: p.mapsUrl,
                distanceKm: p.distanceKm ?? null,
              }));
          })()
        : null,
      env.AUTH_SECRET,
    ),
    voiceGateway,
    controls: createControlService(uow),
    privacy: createPrivacyService(uow),
    insights: createInsightService(uow),
    conversations: createConversationService(uow, env.SIMULATION_ENABLED ? createScriptedAgent(true) : null),
    messaging: createMessagingService(uow, simulated?.messages ?? null, env.APP_URL),
    env,
    log,
    db,
    pool,
    auth: createAuth(env, db, uow, log),
    customers: createCustomerService(uow),
    requests: createRequestService(uow),
    fulfilment: createFulfilmentService(uow, env.SIMULATION_ENABLED),
    discovery: createDiscoveryService(uow, discovery, env.SIMULATION_ENABLED),
  };
}

export type Container = ReturnType<typeof build>;
const store = globalThis as typeof globalThis & { __rugo?: Container };

/** Lazy so builds need no environment; global so dev reloads reuse one pool. */
export const container = (): Container => (store.__rugo ??= build());
