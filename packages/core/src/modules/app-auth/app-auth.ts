import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { Repositories, UnitOfWork } from '../../shared/ports';
import { PROFILE_PURPOSE } from '../consent/consent';
import { normalizeIndianMobile } from '../identity/phone';

/**
 * Customer sign-in for the mobile app: a one-time code to the customer's mobile, then a session token.
 * Entirely separate from staff sign-in. Codes and tokens are stored only as hashes.
 */

/** Privacy notice a new app customer accepts. Must match docs/legal/privacy-notice.md. */
export const APP_NOTICE_VERSION = 'draft-1';
const CODE_TTL_MS = 5 * 60_000;
/** Time to switch to WhatsApp, send the message and come back. */
const WHATSAPP_TTL_MS = 10 * 60_000;
/** WhatsApp codes: 8 characters without look-alikes (0/O, 1/I/L), shown as ABCD-EFGH. */
const WHATSAPP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const WHATSAPP_CODE = /\b([A-HJKMNP-Z2-9]{4})-([A-HJKMNP-Z2-9]{4})\b/;
const MAX_ATTEMPTS = 5;
const CODES_PER_WINDOW = 3;
const WINDOW_MS = 15 * 60_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** Codes one device (IP address) may ask for an hour, across all numbers: stops someone texting many numbers. */
const CODES_PER_IP_HOUR = 10;
/** Default ceiling on codes sent in a day, so a flood cannot run up the SMS bill. */
const DEFAULT_CODES_PER_DAY = 300;
/**
 * An unverified number from a past call is linked on first sign-in only if it is this recent: numbers are reissued
 * after deactivation, so an old match may belong to someone else. Older matches go to an operator to link.
 */
const LINK_UNVERIFIED_WITHIN_MS = 90 * 24 * 60 * 60_000;

export interface SignInChallenge {
  id: string;
  phone: string;
  codeHash: string;
  method: string;
  provenAt: Date | null;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
}
export interface PhoneMatch {
  customerId: string;
  contactId: string;
  verified: boolean;
  contactCreatedAt: Date;
  customerActive: boolean;
}
export interface CustomerSession {
  id: string;
  customerId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date | null;
}

export interface AppAuthRepository {
  countChallengesSince(phone: string, since: Date): Promise<number>;
  createChallenge(c: {
    phone: string;
    codeHash: string;
    expiresAt: Date;
    method?: 'code' | 'whatsapp' | 'telegram';
  }): Promise<{ id: string }>;
  /** WhatsApp challenges for this number that are not used or expired yet, newest first. */
  openWhatsAppChallenges(phone: string, now: Date): Promise<{ id: string; codeHash: string; provenAt: Date | null }[]>;
  markProven(id: string, at: Date): Promise<void>;
  /** Telegram: the account that opened this sign-in in the bot; only its shared number can prove it. */
  attachTelegram(id: string, telegramUserId: string): Promise<void>;
  /** The newest open Telegram sign-in opened by this Telegram account. */
  openTelegramChallenge(
    telegramUserId: string,
    now: Date,
  ): Promise<{ id: string; phone: string; provenAt: Date | null } | null>;
  lockChallenge(id: string): Promise<SignInChallenge | null>;
  recordAttempt(id: string): Promise<void>;
  consumeChallenge(id: string): Promise<void>;
  /** Phone contacts with this number, with whether their customer is still active. */
  phoneMatches(phone: string): Promise<PhoneMatch[]>;
  verifyContact(contactId: string): Promise<void>;
  createSession(s: { customerId: string; tokenHash: string; expiresAt: Date }): Promise<{ id: string }>;
  findSession(tokenHash: string): Promise<CustomerSession | null>;
  touchSession(id: string): Promise<void>;
  revokeSession(tokenHash: string): Promise<void>;
  /** Sets (or clears) the push address of this live sign-in, and takes it off any other sign-in, so a phone that
   * signed in again is told once. Updates before now are not sent. */
  setPushToken(tokenHash: string, pushToken: string | null, now: Date): Promise<boolean>;
  /** Live sign-ins with a push address. */
  pushTargets(now: Date): Promise<PushTarget[]>;
  markPushed(sessionId: string, until: Date): Promise<void>;
  /** The phone uninstalled Rugo or turned notifications off for good. */
  dropPushToken(pushToken: string): Promise<void>;
}

export interface PushTarget {
  sessionId: string;
  customerId: string;
  pushToken: string;
  pushedUntil: Date;
}

/** Expo push addresses look like ExponentPushToken[xxxx]. */
export const pushTokenInput = z.strictObject({
  token: z
    .string()
    .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$/)
    .nullable(),
});

/** Sends a code by SMS, WhatsApp or another channel. Never logs the code. */
export interface OtpSender {
  readonly name: string;
  send(phone: string, code: string): Promise<void>;
}

/**
 * Checks a Firebase phone sign-in token from the app: Firebase sent the SMS and checked the code on the phone.
 * Returns the Firebase user id and the number it proved, or null for anything not valid for this project.
 */
export interface FirebasePhoneVerifier {
  verify(idToken: string): Promise<{ uid: string; phone: string } | null>;
}

export interface AppAuthOptions {
  /** Server secret: codes are kept as HMACs, so a leaked table cannot be brute-forced offline. */
  pepper: string;
  sender: OtpSender | null;
  /**
   * Free sign-in through WhatsApp: the app opens WhatsApp with a code typed in, the caller sends it to Rugo's
   * WhatsApp business number, and that message proves the number. Used for numbers that are not test numbers.
   */
  whatsapp?: { number: string } | null;
  /**
   * Free sign-in through Telegram: the app opens Rugo's sign-in bot, which asks the person to share their phone
   * number; Telegram passes on the number of their own (verified) Telegram account.
   */
  telegram?: { botName: string } | null;
  /** With no sender and no WhatsApp, numbers other than test numbers sign in through Firebase in the app. */
  firebase?: FirebasePhoneVerifier | null;
  /** Numbers that always use a fixed code and send nothing: for app review and demos with made-up data. */
  testPhones?: { numbers: readonly string[]; code: string };
  /** Local development only: return the code in the response. */
  revealCodes?: boolean;
  /** Most codes sent in 24 hours across everyone (default 300). */
  codesPerDay?: number;
  now?: () => Date;
}

export const startSignInInput = z.strictObject({
  phone: z.string().max(32),
  /** How to prove the number, when Rugo offers more than one way (the start answer lists them). */
  method: z.enum(['whatsapp', 'telegram']).optional(),
});
export const firebaseSignInInput = z.strictObject({
  idToken: z.string().min(20).max(4096),
  /** Required only when the number is new to Rugo. */
  acceptNotice: z.literal(APP_NOTICE_VERSION).optional(),
});
export const proofCheckInput = z.strictObject({
  challengeId: z.uuid(),
  code: z.string().regex(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/),
  /** Required only when the number is new to Rugo. */
  acceptNotice: z.literal(APP_NOTICE_VERSION).optional(),
});
export const verifySignInInput = z.strictObject({
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
  /** Required only when the number is new to Rugo. */
  acceptNotice: z.literal(APP_NOTICE_VERSION).optional(),
});

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createAppAuth(uow: UnitOfWork, o: AppAuthOptions) {
  const now = o.now ?? (() => new Date());
  const codeHash = (challengeSalt: string, code: string) =>
    createHmac('sha256', o.pepper).update(`${challengeSalt}:${code}`).digest('hex');
  const whatsappCode = () => {
    const pick = () => WHATSAPP_ALPHABET[randomInt(0, WHATSAPP_ALPHABET.length)] ?? 'A';
    const four = () => Array.from({ length: 4 }, pick).join('');
    return `${four()}-${four()}`;
  };
  const testNumbers = new Set((o.testPhones?.numbers ?? []).map((n) => normalizeIndianMobile(n)));

  const audit = (repos: Repositories, ctx: RequestContext, action: string, objectId: string, objectType = 'customer') =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType,
      objectId,
      requestId: ctx.requestId,
      metadata: {},
    });

  /** Finds or creates the customer for a number the caller has just proved they hold. */
  async function resolveCustomer(
    repos: Repositories,
    phone: string,
    challengeId: string,
    acceptNotice: string | undefined,
  ): Promise<{ customerId: string; created: boolean }> {
    const matches = (await repos.appAuth.phoneMatches(phone)).filter((m) => m.customerActive);
    const verified = matches.find((m) => m.verified);
    if (verified) return { customerId: verified.customerId, created: false };
    const recent = matches.filter((m) => now().getTime() - m.contactCreatedAt.getTime() < LINK_UNVERIFIED_WITHIN_MS);
    const only = recent.length === 1 && matches.length === 1 ? recent[0] : undefined;
    if (only) {
      await repos.appAuth.verifyContact(only.contactId);
      return { customerId: only.customerId, created: false };
    }
    if (!acceptNotice) {
      throw new AppError('CONSENT_REQUIRED', 'Accept the privacy notice to create an account', {
        noticeVersion: APP_NOTICE_VERSION,
      });
    }
    const { id } = await repos.customers.insert({
      displayName: null,
      preferredLanguage: 'en',
      city: null,
      pinCode: null,
    });
    await repos.consents.append(id, {
      purpose: PROFILE_PURPOSE,
      status: 'granted',
      channel: 'app',
      noticeVersion: acceptNotice,
      evidenceRef: `app-sign-in:${challengeId}`,
      recordedBy: `customer:${id}`,
    });
    const contact = await repos.customers.insertContact(id, { channel: 'phone', normalized: phone });
    await repos.appAuth.verifyContact(contact.id);
    // Older or several unverified records with this number stay separate until an operator links them.
    if (matches.length) await audit(repos, ctxFor(id), 'customer.possible_duplicate', id);
    return { customerId: id, created: true };
  }

  const ctxFor = (customerId: string): RequestContext => ({
    actor: { type: 'customer', id: customerId },
    requestId: randomUUID(),
  });

  return {
    /** Sends a code. Says nothing about whether the number has an account. */
    /** `ip`: the caller's address when the proxy in front supplies it; kept only as a keyed hash, for a day. */
    async start(
      input: unknown,
      ip: string | null = null,
    ): Promise<
      | { challengeId: string; expiresInSeconds: number; devCode?: string }
      | {
          method: 'whatsapp' | 'telegram';
          challengeId: string;
          code: string;
          link: string;
          expiresInSeconds: number;
        }
      | { method: 'choose'; options: ('whatsapp' | 'telegram')[] }
      | { method: 'firebase'; phone: string }
    > {
      const { phone: raw, method: asked } = startSignInInput.parse(input);
      const phone = normalizeIndianMobile(raw);
      const isTest = testNumbers.has(phone);
      // Free ways for numbers that are not test numbers, in the order the app shows them.
      const offered = [...(o.whatsapp ? ['whatsapp' as const] : []), ...(o.telegram ? ['telegram' as const] : [])];
      if (asked && !offered.includes(asked) && !isTest)
        throw new AppError('UNAVAILABLE', 'This way of signing in is not switched on');
      if (!isTest && !o.sender && !o.revealCodes && !asked && offered.length > 1)
        return { method: 'choose', options: offered };
      const method =
        isTest || o.sender || o.revealCodes ? 'code' : (asked ?? offered[0] ?? (o.firebase ? 'firebase' : null));
      // Firebase sends the SMS from the app and checks the code there; the app then calls signInWithFirebase.
      if (method === 'firebase') return { method, phone };
      if (!method) throw new AppError('UNAVAILABLE', 'Sign-in codes cannot be sent yet');
      const code =
        method !== 'code'
          ? whatsappCode()
          : isTest && o.testPhones
            ? o.testPhones.code
            : String(randomInt(0, 1_000_000)).padStart(6, '0');
      const ttl = method === 'code' ? CODE_TTL_MS : WHATSAPP_TTL_MS;
      const salt = randomUUID();
      const { id } = await uow.run(async (repos) => {
        const recent = await repos.appAuth.countChallengesSince(phone, new Date(now().getTime() - WINDOW_MS));
        if (recent >= CODES_PER_WINDOW) throw new AppError('RATE_LIMITED', 'Too many codes; try again in 15 minutes');
        // Test numbers send nothing, so they cost nothing and are not counted.
        if (!isTest) {
          const hourAgo = new Date(now().getTime() - 3_600_000);
          if (
            ip &&
            !(await repos.limits.take(
              `signin-ip:${createHmac('sha256', o.pepper).update(`ip:${ip}`).digest('hex')}`,
              hourAgo,
              CODES_PER_IP_HOUR,
            ))
          )
            throw new AppError('RATE_LIMITED', 'Too many codes from this device; try again in an hour');
          const dayAgo = new Date(now().getTime() - 86_400_000);
          if (!(await repos.limits.take('signin-codes', dayAgo, o.codesPerDay ?? DEFAULT_CODES_PER_DAY)))
            throw new AppError('UNAVAILABLE', 'Sign-in is busy right now; try again later');
        }
        return repos.appAuth.createChallenge({
          phone,
          codeHash: `${salt}.${codeHash(salt, code)}`,
          expiresAt: new Date(now().getTime() + ttl),
          method,
        });
      });
      if (method === 'telegram' && o.telegram) {
        // Telegram start links allow [A-Za-z0-9_-] up to 64 characters: the challenge id and the code fit.
        return {
          method,
          challengeId: id,
          code,
          link: `https://t.me/${o.telegram.botName}?start=${id.replaceAll('-', '')}_${code}`,
          expiresInSeconds: ttl / 1000,
        };
      }
      if (method === 'whatsapp' && o.whatsapp) {
        const text = `Rugo sign-in code: ${code}`;
        return {
          method,
          challengeId: id,
          code,
          link: `https://wa.me/${o.whatsapp.number}?text=${encodeURIComponent(text)}`,
          expiresInSeconds: ttl / 1000,
        };
      }
      if (!isTest && o.sender) await o.sender.send(phone, code);
      return {
        challengeId: id,
        expiresInSeconds: CODE_TTL_MS / 1000,
        ...(o.revealCodes && !isTest ? { devCode: code } : {}),
      };
    },

    /** Checks the code; returns a session token for the app to keep in secure storage. */
    async verify(input: unknown): Promise<{ token: string; customerId: string; expiresAt: Date; created: boolean }> {
      const { challengeId, code, acceptNotice } = verifySignInInput.parse(input);
      const token = randomBytes(32).toString('base64url');
      // A wrong code is recorded in its own transaction, so the attempt counts even though the call fails.
      const outcome = await uow.run(async (repos) => {
        const c = await repos.appAuth.lockChallenge(challengeId);
        // A WhatsApp code is known to the app that asked for it, so only a WhatsApp message can complete it.
        if (!c || c.method !== 'code' || c.consumedAt || c.expiresAt <= now() || c.attempts >= MAX_ATTEMPTS)
          return { ok: false as const };
        const [salt = '', hash = ''] = c.codeHash.split('.');
        if (!sameHash(codeHash(salt, code), hash)) {
          await repos.appAuth.recordAttempt(challengeId);
          return { ok: false as const };
        }
        const { customerId, created } = await resolveCustomer(repos, c.phone, challengeId, acceptNotice);
        await repos.appAuth.consumeChallenge(challengeId);
        const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
        await repos.appAuth.createSession({ customerId, tokenHash: sha256(token), expiresAt });
        await audit(repos, ctxFor(customerId), created ? 'customer.created_in_app' : 'customer.signed_in', customerId);
        return { ok: true as const, customerId, created, expiresAt };
      });
      if (!outcome.ok) throw new AppError('UNAUTHENTICATED', 'The code is wrong or has expired');
      return { token, customerId: outcome.customerId, expiresAt: outcome.expiresAt, created: outcome.created };
    },

    /**
     * A WhatsApp message to Rugo's business number (from the webhook, after its signature was checked). If it
     * carries the code of an open WhatsApp sign-in for the number it came from, that sign-in is proved.
     * `from`: WhatsApp's id of the sender, the number in digits (e.g. 919812345678).
     */
    /** 'repeat': Meta delivered the same message again, or the caller sent it twice. */
    async proveWhatsApp(from: string, text: string): Promise<'proven' | 'repeat' | 'no-match' | 'no-code'> {
      const found = WHATSAPP_CODE.exec(text.toUpperCase());
      if (!found) return 'no-code';
      let phone: string;
      try {
        phone = normalizeIndianMobile(from);
      } catch {
        return 'no-match';
      }
      const code = `${found[1]}-${found[2]}`;
      return uow.run(async (repos) => {
        for (const c of await repos.appAuth.openWhatsAppChallenges(phone, now())) {
          const [salt = '', hash = ''] = c.codeHash.split('.');
          if (sameHash(codeHash(salt, code), hash)) {
            if (c.provenAt) return 'repeat' as const;
            await repos.appAuth.markProven(c.id, now());
            return 'proven' as const;
          }
        }
        return 'no-match' as const;
      });
    },

    /**
     * Someone opened Rugo's sign-in bot from the app's link ("/start <challenge>_<code>"). Ties the sign-in to
     * their Telegram account, so only that account's shared number can prove it.
     * 'ask-contact': ask them to share their number. 'use-button': they typed something while their sign-in waits.
     * 'done': already proved. 'invalid': expired, used, or not a Rugo link.
     */
    async openTelegram(
      telegramUserId: string,
      text: string,
    ): Promise<'ask-contact' | 'use-button' | 'done' | 'invalid' | 'not-start'> {
      const found = /^\/start(?:@\w+)?\s+([0-9a-f]{32})_([A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4})$/.exec(text.trim());
      if (!found?.[1] || !found[2]) {
        if (text.trim().startsWith('/start')) return 'invalid';
        // Typed text (often the number itself) while their sign-in waits: typing proves nothing, so point at the button.
        const open = await uow.run((repos) => repos.appAuth.openTelegramChallenge(telegramUserId, now()));
        return open && !open.provenAt ? 'use-button' : 'not-start';
      }
      const hex = found[1];
      const challengeId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      const code = found[2];
      return uow.run(async (repos) => {
        const c = await repos.appAuth.lockChallenge(challengeId);
        if (!c || c.method !== 'telegram' || c.consumedAt || c.expiresAt <= now()) return 'invalid';
        const [salt = '', hash = ''] = c.codeHash.split('.');
        if (!sameHash(codeHash(salt, code), hash)) return 'invalid';
        if (c.provenAt) return 'done';
        await repos.appAuth.attachTelegram(challengeId, telegramUserId);
        return 'ask-contact';
      });
    },

    /**
     * The person shared a phone number in the bot. It proves their sign-in only if it is their own Telegram
     * account's number (Telegram sets the contact's user id) and the number they typed in the app.
     */
    async proveTelegram(
      telegramUserId: string,
      contact: { userId: string | null; phone: string },
    ): Promise<'proven' | 'repeat' | 'not-own' | 'other-number' | 'no-match'> {
      if (contact.userId !== telegramUserId) return 'not-own';
      let phone: string;
      try {
        phone = normalizeIndianMobile(contact.phone);
      } catch {
        return 'other-number';
      }
      return uow.run(async (repos) => {
        const c = await repos.appAuth.openTelegramChallenge(telegramUserId, now());
        if (!c) return 'no-match' as const;
        if (c.phone !== phone) return 'other-number' as const;
        if (c.provenAt) return 'repeat' as const;
        await repos.appAuth.markProven(c.id, now());
        return 'proven' as const;
      });
    },

    /**
     * The app asks, every few seconds, whether WhatsApp or Telegram has proved the number. Only the app that started the
     * sign-in knows both the challenge id and the code. Once proved, signs in as after a typed code.
     */
    async checkProof(
      input: unknown,
    ): Promise<
      | { status: 'waiting' }
      | { status: 'signed-in'; token: string; customerId: string; expiresAt: Date; created: boolean }
    > {
      const { challengeId, code, acceptNotice } = proofCheckInput.parse(input);
      const token = randomBytes(32).toString('base64url');
      const outcome = await uow.run(async (repos) => {
        const c = await repos.appAuth.lockChallenge(challengeId);
        if (!c || c.method === 'code' || c.consumedAt || c.expiresAt <= now() || c.attempts >= MAX_ATTEMPTS)
          return { ok: false as const };
        const [salt = '', hash = ''] = c.codeHash.split('.');
        if (!sameHash(codeHash(salt, code), hash)) {
          await repos.appAuth.recordAttempt(challengeId);
          return { ok: false as const };
        }
        if (!c.provenAt) return { ok: 'waiting' as const };
        const { customerId, created } = await resolveCustomer(
          repos,
          c.phone,
          `${c.method}:${challengeId}`,
          acceptNotice,
        );
        await repos.appAuth.consumeChallenge(challengeId);
        const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
        await repos.appAuth.createSession({ customerId, tokenHash: sha256(token), expiresAt });
        await audit(repos, ctxFor(customerId), created ? 'customer.created_in_app' : 'customer.signed_in', customerId);
        return { ok: true as const, customerId, created, expiresAt };
      });
      if (outcome.ok === 'waiting') return { status: 'waiting' };
      if (!outcome.ok) throw new AppError('UNAUTHENTICATED', 'The sign-in has expired; start again');
      return {
        status: 'signed-in',
        token,
        customerId: outcome.customerId,
        expiresAt: outcome.expiresAt,
        created: outcome.created,
      };
    },

    /**
     * Signs in with a Firebase phone sign-in: the token proves the number, so the account is found or created
     * exactly as after a Rugo code. Firebase limits and bills the SMS; Rugo keeps only the Firebase user id as
     * evidence of the sign-in.
     */
    async signInWithFirebase(
      input: unknown,
    ): Promise<{ token: string; customerId: string; expiresAt: Date; created: boolean }> {
      if (!o.firebase) throw new AppError('UNAVAILABLE', 'Sign-in with Firebase is not switched on');
      const { idToken, acceptNotice } = firebaseSignInInput.parse(input);
      const proved = await o.firebase.verify(idToken);
      if (!proved) throw new AppError('UNAUTHENTICATED', 'The sign-in has expired; ask for a new code');
      let phone: string;
      try {
        phone = normalizeIndianMobile(proved.phone);
      } catch {
        throw new AppError('UNSUPPORTED_REQUEST', 'Only Indian mobile numbers can sign in');
      }
      const token = randomBytes(32).toString('base64url');
      const outcome = await uow.run(async (repos) => {
        const { customerId, created } = await resolveCustomer(repos, phone, `firebase:${proved.uid}`, acceptNotice);
        const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
        await repos.appAuth.createSession({ customerId, tokenHash: sha256(token), expiresAt });
        await audit(repos, ctxFor(customerId), created ? 'customer.created_in_app' : 'customer.signed_in', customerId);
        return { customerId, created, expiresAt };
      });
      return { token, ...outcome };
    },

    /** The signed-in customer, or null. A revoked, expired or erased account never authenticates. */
    async authenticate(token: string): Promise<RequestContext | null> {
      if (!token || token.length > 100) return null;
      return uow.run(async (repos) => {
        const session = await repos.appAuth.findSession(sha256(token));
        if (!session || session.revokedAt || session.expiresAt <= now()) return null;
        const customer = await repos.customers.findById(session.customerId);
        if (customer?.status !== 'active') return null;
        if (!session.lastSeenAt || now().getTime() - session.lastSeenAt.getTime() > 60 * 60_000)
          await repos.appAuth.touchSession(session.id);
        return ctxFor(session.customerId);
      });
    },

    /** The app sends its push address after sign-in (or null to stop). Only for this sign-in. */
    async setPushToken(token: string, input: unknown): Promise<{ enabled: boolean }> {
      const { token: pushToken } = pushTokenInput.parse(input);
      const ok = await uow.run((repos) => repos.appAuth.setPushToken(sha256(token), pushToken, now()));
      if (!ok) throw new AppError('UNAUTHENTICATED', 'Sign in again');
      return { enabled: pushToken !== null };
    },

    signOut(token: string): Promise<void> {
      return uow.run((repos) => repos.appAuth.revokeSession(sha256(token)));
    },
  };
}
export type AppAuth = ReturnType<typeof createAppAuth>;
