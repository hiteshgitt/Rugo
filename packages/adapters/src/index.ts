import type { DiscoveredBusiness, ProviderDiscovery } from '@rugo/core';

/** Fictional results for development. Names say so, and numbers are never dialled by the platform. */
export function createSimulatedDiscovery(allowed: boolean): ProviderDiscovery {
  if (!allowed) throw new Error('Simulated discovery is disabled in this environment');
  return {
    sourceKey: 'simulated',
    search: async ({ category, city }): Promise<DiscoveredBusiness[]> =>
      ['One', 'Two', 'Three'].map((n, i) => ({
        name: `Simulated Provider ${n}`,
        category,
        city,
        locality: null,
        phone: `+9160000000${i}0`,
        externalRef: `sim:${category}:${city.toLowerCase()}:${i + 1}`,
      })),
  };
}
export * from './simulated-payments';
export * from './simulated-channels';
export * from './gemini-intake-agent';
export * from './gemini-speech';
export * from './gemini-live';
export * from './places';
export * from './web-prices';
export * from './price-reader';
export * from './telegram-alerts';
export * from './expo-push';
export * from './firebase-token';
export * from './whatsapp';
export * from './telegram-sign-in';
