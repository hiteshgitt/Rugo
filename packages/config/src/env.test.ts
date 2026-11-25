import { describe, expect, it } from 'vitest';
import { parseEnv, parseWorkerEnv } from './env';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  APP_URL: 'http://localhost:3000',
  AUTH_SECRET: 'x'.repeat(32),
};

describe('parseEnv', () => {
  it('applies defaults', () => expect(parseEnv(valid)).toMatchObject({ NODE_ENV: 'development', LOG_LEVEL: 'info' }));
  it('reports names without leaking values', () => {
    expect(() => parseEnv({ ...valid, AUTH_SECRET: 'short-secret' })).toThrow(/AUTH_SECRET/);
    expect(() => parseEnv({ ...valid, AUTH_SECRET: 'short-secret' })).not.toThrow(/short-secret/);
  });
  it('requires https in production', () =>
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production', APP_URL: 'http://rugo.test' })).toThrow(/APP_URL/));
  it('refuses simulation anywhere but localhost', () => {
    expect(parseEnv(valid).SIMULATION_ENABLED).toBe(false);
    expect(parseEnv({ ...valid, SIMULATION_ENABLED: 'true' }).SIMULATION_ENABLED).toBe(true);
    expect(() => parseEnv({ ...valid, SIMULATION_ENABLED: 'true', APP_URL: 'https://rugo.test' })).toThrow(
      /SIMULATION/,
    );
  });
  it('refuses worker simulation anywhere but localhost', () =>
    expect(() => parseWorkerEnv({ ...valid, SIMULATION_ENABLED: 'true', APP_URL: 'https://rugo.test' })).toThrow(
      /SIMULATION/,
    ));
  it('rejects the example secret in production', () =>
    expect(() =>
      parseEnv({
        ...valid,
        NODE_ENV: 'production',
        APP_URL: 'https://rugo.test',
        AUTH_SECRET: `change-me-${'x'.repeat(32)}`,
      }),
    ).toThrow(/AUTH_SECRET/));
});
