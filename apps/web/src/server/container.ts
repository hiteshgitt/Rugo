import { createLogger, parseEnv } from '@rugo/config';
import {
  createScriptedAgent,
  createSimulatedChannel,
  createSimulatedDiscovery,
  createSimulatedMessages,
} from '@rugo/adapters';
import {
  createControlService,
  createConversationService,
  createCustomerService,
  createInsightService,
  createMessagingService,
  createPrivacyService,
  createDiscoveryService,
  createFulfilmentService,
  createRequestService,
} from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { createAuth } from './auth';

function build() {
  const env = parseEnv(process.env);
  const log = createLogger('web', env.LOG_LEVEL);
  const { db, pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'));
  const uow = createUnitOfWork(db);
  const discovery = env.SIMULATION_ENABLED ? createSimulatedDiscovery(true) : null;
  const simulated = env.SIMULATION_ENABLED
    ? {
        channel: createSimulatedChannel(true, `simulated-channel:${env.AUTH_SECRET}`),
        messages: createSimulatedMessages(true, `simulated-messages:${env.AUTH_SECRET}`),
      }
    : null;
  return {
    simulated,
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
