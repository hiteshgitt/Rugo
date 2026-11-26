import { resetDatabase, setDailyLimit } from './database';

await resetDatabase('rugo_e2e');
await setDailyLimit('rugo_e2e', 10_000);
