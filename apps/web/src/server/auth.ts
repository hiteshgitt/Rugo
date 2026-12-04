import type { Env, Logger } from '@rugo/config';
import type { UnitOfWork } from '@rugo/core';
import { schema, type Database } from '@rugo/db';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

export function createAuth(env: Env, db: Database, uow: UnitOfWork, log: Logger) {
  return betterAuth({
    appName: 'Rugo',
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    telemetry: { enabled: false },
    logger: {
      level: 'warn',
      log: (level, message) => log[level === 'error' ? 'error' : 'warn']({ source: 'auth' }, message),
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.staffUsers,
        session: schema.staffSessions,
        account: schema.staffAccounts,
        verification: schema.staffVerifications,
        twoFactor: schema.staffTwoFactors,
        rateLimit: schema.authRateLimits,
      },
    }),
    advanced: {
      database: { generateId: 'uuid' },
      // Behind Cloudflare, X-Forwarded-For carries whatever the client sent first, so a faked value makes every
      // sign-in share one rate-limit bucket (anyone could lock staff out). The proxy's own header cannot be faked.
      ...(env.CLIENT_IP_HEADER ? { ipAddress: { ipAddressHeaders: [env.CLIENT_IP_HEADER] } } : {}),
    },
    // Staff accounts are created by an administrator only.
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    user: {
      additionalFields: {
        role: { type: 'string', required: true, input: false },
        disabledAt: { type: 'date', required: false, input: false },
      },
    },
    session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 },
    rateLimit: {
      enabled: env.NODE_ENV === 'production',
      storage: 'database',
      window: 60,
      max: 60,
      customRules: { '/sign-in/email': { window: 60, max: 5 }, '/two-factor/*': { window: 60, max: 5 } },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (!['/sign-in/email', '/two-factor/verify-totp', '/two-factor/verify-backup-code'].includes(ctx.path)) return;
        if (!(ctx.context.returned instanceof APIError)) return;
        // The email tried is not recorded: it may be a mistyped password.
        await uow.run((repos) =>
          repos.audit.append({
            actorType: 'system',
            actorId: 'auth',
            action: 'staff.sign_in_failed',
            objectType: 'auth',
            objectId: ctx.path,
            requestId: randomUUID(),
            metadata: {},
          }),
        );
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const [user] = await db
              .select({ disabledAt: schema.staffUsers.disabledAt })
              .from(schema.staffUsers)
              .where(eq(schema.staffUsers.id, session.userId));
            return Boolean(user && !user.disabledAt);
          },
          // Fires after the password step too, so it does not by itself prove MFA passed.
          after: (session) =>
            uow.run((repos) =>
              repos.audit.append({
                actorType: 'staff',
                actorId: session.userId,
                action: 'staff.session_created',
                objectType: 'staff',
                objectId: session.userId,
                requestId: randomUUID(),
                metadata: {},
              }),
            ),
        },
      },
    },
    plugins: [twoFactor({ issuer: 'Rugo' })],
  });
}

export type Auth = ReturnType<typeof createAuth>;
