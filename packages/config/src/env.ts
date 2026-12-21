import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Restricted application role. Must not own tables. */
    DATABASE_URL: postgresUrl,
    APP_URL: z.url({ protocol: /^https?$/ }),
    AUTH_SECRET: z.string().min(32),
    /** Fictional providers for local development. Refused on any non-local APP_URL. */
    SIMULATION_ENABLED: z.stringbool().default(false),
    /** Staff-only voice test page using Gemini. Test speech only: free-tier inputs may be kept by Google. */
    VOICE_TEST_ENABLED: z.stringbool().default(false),
    GEMINI_API_KEY: z.string().min(20).optional(),
    /** Shared with the voice gateway to sign one-minute call tickets. Live voice test is off without it. */
    VOICE_GATEWAY_SECRET: z.string().min(32).optional(),
    /** Customer app test numbers (comma-separated) that always use APP_TEST_CODE and send nothing. Made-up data only. */
    APP_TEST_PHONES: z.string().max(500).optional(),
    APP_TEST_CODE: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    /**
     * Rugo's Telegram sign-in bot (its own bot, made with @BotFather): free sign-in for the customer app. On when
     * all three are set. The webhook secret is any 24+ letters/digits, also given to Telegram's setWebhook.
     */
    SIGNIN_TELEGRAM_BOT_TOKEN: z
      .string()
      .regex(/^\d+:[\w-]{30,}$/)
      .optional(),
    /** The bot's username, without @ (e.g. RugoSignInBot). */
    SIGNIN_TELEGRAM_BOT_NAME: z
      .string()
      .regex(/^[A-Za-z][\w]{3,31}$/)
      .optional(),
    SIGNIN_TELEGRAM_WEBHOOK_SECRET: z
      .string()
      .regex(/^[\w-]{24,256}$/)
      .optional(),
    /**
     * Free sign-in through WhatsApp (Meta's WhatsApp Cloud API). On when the number, app secret and verify token
     * are all set. WHATSAPP_NUMBER: Rugo's WhatsApp business number in digits with the country code (919…).
     */
    WHATSAPP_NUMBER: z
      .string()
      .regex(/^[1-9]\d{9,14}$/)
      .optional(),
    /** Meta app secret: checks that webhook deliveries come from Meta. */
    WHATSAPP_APP_SECRET: z.string().min(16).optional(),
    /** Any long random text, entered in Meta's webhook settings too. */
    WHATSAPP_VERIFY_TOKEN: z.string().min(16).optional(),
    /** Optional: reply "go back to the app" on WhatsApp. Needs both. */
    WHATSAPP_ACCESS_TOKEN: z.string().min(20).optional(),
    WHATSAPP_PHONE_NUMBER_ID: z
      .string()
      .regex(/^\d{5,20}$/)
      .optional(),
    /**
     * Firebase project id (as in the Firebase console's URL). With it, numbers that are not test numbers sign in to
     * the customer app through Firebase phone sign-in; without it, only test numbers can.
     */
    FIREBASE_PROJECT_ID: z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
      .optional(),
    /** Where browsers reach the gateway. Defaults to /live on the app's own address. */
    VOICE_GATEWAY_URL: z.url({ protocol: /^wss?$/ }).optional(),
    /** Google Places details: business phone numbers for staff answering shop questions. */
    GOOGLE_MAPS_API_KEY: z.string().min(20).optional(),
    /** Tavily web search (free tier) for the app's shopping list prices. Off without it. */
    TAVILY_API_KEY: z.string().min(10).optional(),
    /**
     * Header holding the caller's real IP, set by the proxy in front (e.g. `cf-connecting-ip` behind Cloudflare). Sign-in
     * rate limits use it. Set it only when every request comes through that proxy: anyone else could fake it.
     */
    /** Username of Rugo's Telegram bot for shops (e.g. RugoShopsBot): shops link it to hear about new questions. */
    SHOP_TELEGRAM_BOT_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_]{5,32}$/)
      .optional(),
    CLIENT_IP_HEADER: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.VOICE_TEST_ENABLED && !env.GEMINI_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['GEMINI_API_KEY'], message: 'is required when VOICE_TEST_ENABLED is on' });
    }
    const local = ['localhost', '127.0.0.1'].includes(new URL(env.APP_URL).hostname);
    if (env.SIMULATION_ENABLED && !local) {
      ctx.addIssue({ code: 'custom', path: ['SIMULATION_ENABLED'], message: 'is only allowed on localhost' });
    }
    if (env.NODE_ENV !== 'production') return;
    if (!local && !env.APP_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'must use https in production' });
    }
    if (env.AUTH_SECRET.includes('change-me')) {
      ctx.addIssue({ code: 'custom', path: ['AUTH_SECRET'], message: 'must not be the example value' });
    }
  });

const workerSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: postgresUrl,
    APP_URL: z.url({ protocol: /^https?$/ }),
    SIMULATION_ENABLED: z.stringbool().default(false),
    /** Telegram bot that sends alerts to a person (free). Logs only without both. */
    ALERT_TELEGRAM_BOT_TOKEN: z
      .string()
      .regex(/^\d+:[\w-]{30,}$/)
      .optional(),
    ALERT_TELEGRAM_CHAT_ID: z
      .string()
      .regex(/^-?\d{1,20}$/)
      .optional(),
    /** Rugo's Telegram bot for shops (separate from the alerts bot): tells shops about new customer questions. */
    SHOP_TELEGRAM_BOT_TOKEN: z
      .string()
      .regex(/^\d+:[\w-]{30,}$/)
      .optional(),
    /** Phone notifications to app users through Expo's free push service. */
    PUSH_ENABLED: z.stringbool().default(true),
    /** Optional expo.dev access token: with "enhanced push security" on, only Rugo can notify its users' phones. */
    EXPO_ACCESS_TOKEN: z
      .string()
      .regex(/^[\w-]{20,200}$/)
      .optional(),
    /** Dead-man's switch pinged every minute (e.g. Healthchecks.io); it alerts when the worker or server stops. */
    HEALTHCHECK_PING_URL: z.url({ protocol: /^https$/ }).optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.ALERT_TELEGRAM_BOT_TOKEN) !== Boolean(env.ALERT_TELEGRAM_CHAT_ID)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALERT_TELEGRAM_CHAT_ID'],
        message: 'set both Telegram values or neither',
      });
    }
    if (env.SIMULATION_ENABLED && !['localhost', '127.0.0.1'].includes(new URL(env.APP_URL).hostname)) {
      ctx.addIssue({ code: 'custom', path: ['SIMULATION_ENABLED'], message: 'is only allowed on localhost' });
    }
  });

export type Env = z.infer<typeof schema>;
export type WorkerEnv = z.infer<typeof workerSchema>;
type Source = Record<string, string | undefined>;

function parse<T>(target: z.ZodType<T>, source: Source): T {
  const result = target.safeParse(source);
  if (!result.success) {
    // Names and reasons only: values may be secrets.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}

export const parseEnv = (source: Source): Env => parse(schema, source);
export const parseWorkerEnv = (source: Source): WorkerEnv => parse(workerSchema, source);

const gatewaySchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: postgresUrl,
  /** Browsers must connect from this origin. */
  APP_URL: z.url({ protocol: /^https?$/ }),
  GEMINI_API_KEY: z.string().min(20),
  VOICE_GATEWAY_SECRET: z.string().min(32),
  PORT: z.coerce.number().int().positive().default(3002),
  /** Free-tier Live sessions are limited; extra callers are told to try later. */
  VOICE_MAX_CALLS: z.coerce.number().int().positive().default(3),
  /** Google Places (New) for local business search during calls. Search is off without it. */
  GOOGLE_MAPS_API_KEY: z.string().min(20).optional(),
  /** Tavily web search (free: 1,000 searches a month) for online prices. Online prices are off without it. */
  TAVILY_API_KEY: z.string().min(10).optional(),
  /** Password Exotel sends (user `rugo`) when it opens a call stream. The phone route is off without it. */
  EXOTEL_STREAM_SECRET: z.string().min(24).optional(),
  /** Fixed script lines are voiced once and kept here. Must be writable. */
  SCRIPT_AUDIO_DIR: z.string().default('.script-audio'),
});
export type GatewayEnv = z.infer<typeof gatewaySchema>;
export function parseGatewayEnv(source: Record<string, string | undefined>): GatewayEnv {
  const result = gatewaySchema.safeParse(source);
  if (!result.success)
    throw new Error(`Invalid gateway environment: ${result.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return result.data;
}
