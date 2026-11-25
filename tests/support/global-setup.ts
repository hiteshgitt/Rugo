import { resetDatabase, setDailyLimit } from './database';

export default async () => {
  await resetDatabase('rugo_test');
  await setDailyLimit('rugo_test', 10_000);
};
